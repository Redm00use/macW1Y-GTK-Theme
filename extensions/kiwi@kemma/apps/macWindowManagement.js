// SPDX-License-Identifier: GPL-3.0-or-later














import Meta from 'gi://Meta';
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MOVING_GRAB_OPS = [
    Meta.GrabOp.MOVING,
    Meta.GrabOp.MOVING_UNCONSTRAINED,
];

const PANEL_ANIM_MS = 240;
const DOCK_ANIM_MS = 0.25;
const EDGE_TRIGGER_PX = 4;
const LEAVE_DEBOUNCE_MS = 260;

let _enabled = false;
let _signals = [];


let _draggingWindow = null;
let _dragPollTimer = null;
let _showingTilePreview = false;
let _snapWindow = null;
let _lastDragEndTime = 0;


let _hasFullscreen = false;
let _isUnfullscreenAnimating = false;
let _topTriggerActor = null;
let _bottomTriggerActor = null;
let _panelRevealed = false;
let _panelHiding = false;
let _dockRevealed = false;
let _panelHideTimer = null;
let _dockHideTimer = null;
let _fullscreenWatcherTimer = null;
let _recomputeIdleId = null;
let _shrunkActors = new Set();
let _fsDragState = null;

function _getPanelBox() {
    return Main.layoutManager?.panelBox ?? null;
}

function _getPanelHeight() {
    return _getPanelBox()?.height || Main.panel?.height || 38;
}

function _getDockContainer() {
    try {
        const cdl = Main.extensionManager?.lookup('cupertino-dock-lite@rinzler69-wastaken.github.com')?.stateObj;
        if (cdl?.dashContainer)
            return cdl.dashContainer;
        const dockActor = Main.uiGroup?.get_children()?.find(c => c.name === 'dashtodockContainer');
        if (dockActor)
            return dockActor;
        const d2d = Main.extensionManager?.lookup('dash2dock-motion@unmade.space')?.stateObj;
        if (d2d?._dockManager?.docks?.length)
            return d2d._dockManager.docks[0];
    } catch (_) {}
    return null;
}

function _setPanelTrackFullscreen(enable) {
    try {
        const lm = Main.layoutManager;
        const panelBox = _getPanelBox();
        if (!lm || !panelBox) return;

        const tracked = lm._trackedActors?.find(a => a && a.actor === panelBox);
        if (tracked && typeof tracked.trackFullscreen === 'boolean') {
            tracked.trackFullscreen = enable;
        }
    } catch (_) {}
}

function _installerOwnsFullscreen() {
    let win = global.display.get_focus_window();
    for (let depth = 0; win && depth < 8; depth++) {
        if (win.get_gtk_application_id?.() === 'org.mactheme.installer.gui' && win.is_fullscreen())
            return true;
        win = win.get_transient_for?.();
    }
    return false;
}

function _isAnyPanelMenuOpen() {
    try {
        if (Main.panel?.menuManager?._activeMenu) return true;
        if (Main.panel?.statusArea) {
            for (const indicator of Object.values(Main.panel.statusArea)) {
                if (indicator?.menu?.isOpen) return true;
            }
        }
        if (globalThis._tahoeQSIsOpen || globalThis._tahoeNCIsOpen) return true;
        if (Main.overview?.visible) return true;
    } catch (_) {}
    return false;
}

function _isAnyDockPopupOpen() {
    try {
        if (Main.layoutManager?.modalCount > 0) return true;
        const cdl = Main.extensionManager?.lookup('cupertino-dock-lite@rinzler69-wastaken.github.com')?.stateObj;
        if (cdl?.animator?.isJumping?.()) return true;
    } catch (_) {}
    return false;
}

function _getFullscreenActors(monitorIndex) {
    const ws = global.workspace_manager?.get_active_workspace();
    if (!ws) return [];
    const windows = ws.list_windows?.() || [];
    return windows
        .filter(w => !w.minimized && w.window_type === Meta.WindowType.NORMAL && (monitorIndex === undefined || w.get_monitor() === monitorIndex))
        .filter(w => w.is_fullscreen() || (w.maximized_vertically && w.maximized_horizontally && _hasFullscreen))
        .map(w => w.get_compositor_private())
        .filter(Boolean);
}

function _restoreShrunkActors(animated = true) {
    for (const actor of _shrunkActors) {
        try {
            if (actor && !actor.is_finalized?.()) {
                actor.remove_all_transitions();
                if (animated) {
                    actor.ease({
                        translation_y: 0,
                        scale_y: 1.0,
                        duration: PANEL_ANIM_MS,
                        mode: Clutter.AnimationMode.EASE_IN_QUAD,
                    });
                } else {
                    actor.translation_y = 0;
                    actor.scale_y = 1.0;
                }
            }
        } catch (_) {}
    }
    _shrunkActors.clear();
}

let _panelIsSolid = false;
function _setPanelSolidDarkStyle(enable) {
    if (enable ? _panelIsSolid : !_panelIsSolid)
        return;
    _panelIsSolid = enable;
    try {
        const panelBox = _getPanelBox();
        const panel = Main.panel;
        const bmsBg = panelBox?.get_children?.()?.find(c => c.name === 'bms-panel-backgroundgroup');

        if (enable) {
            if (panelBox) {
                // Drawn by the actor itself: a style would restyle all that is in the bar
                panelBox.set_background_color(new Cogl.Color({red: 0, green: 0, blue: 0, alpha: 255}));
            }
            if (panel) {
                panel.remove_style_class_name('tahoe-ink-dark');
                panel.add_style_class_name('tahoe-ink-light');
            }
            if (bmsBg) {
                bmsBg.opacity = 0;
            }
        } else {
            if (panelBox) {
                panelBox.set_background_color(null);
            }
            if (bmsBg) {
                bmsBg.opacity = 255;
            }
            if (panelBox) {
                panelBox.queue_redraw?.();
            }
            if (panel) {
                panel.queue_redraw?.();
            }
        }
    } catch (_) {}
}





// The movement itself is drawn by fullscreenTransition.js
export function animateEnterFullscreen(win, startRect = null) {
    if (!win || win.window_type !== Meta.WindowType.NORMAL)
        return;
    const rect = startRect || win.get_frame_rect();
    win._macFullscreenFromRect = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    try { win.make_fullscreen(); } catch (_) {}
}

function _startMenubarDockUnfullscreenAnim() {
    _isUnfullscreenAnimating = true;

    const panelBox = _getPanelBox();
    const panelHeight = _getPanelHeight();
    if (panelBox) {
        panelBox.visible = true;
        _setPanelTrackFullscreen(false);
        _setPanelSolidDarkStyle(false);
        panelBox.remove_all_transitions();
        if (panelBox.translation_y !== 0 || !_panelRevealed) {
            panelBox.translation_y = -panelHeight;
            panelBox.ease({
                translation_y: 0,
                duration: 280,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            });
        }
    }

    const dc = _getDockContainer();
    if (dc && typeof dc._animateIn === 'function') {
        try { dc._animateIn(0.28, 0); } catch (_) {}
    }
}

function _finishUnfullscreenTransition(win, onComplete = null, targetRect = null, animGen = null) {
    if (win && animGen !== null && win._macFsAnimGen !== animGen)
        return;
    _isUnfullscreenAnimating = false;
    if (win) {
        win._macExitingFullscreen = false;
        const actor = win.get_compositor_private();
        if (actor && !actor.is_finalized?.()) {
            actor.translation_x = 0;
            actor.translation_y = 0;
            actor.scale_x = 1.0;
            actor.scale_y = 1.0;
            actor.set_pivot_point(0, 0);
        }
    }

    const panelBox = _getPanelBox();
    if (panelBox) {
        panelBox.translation_y = 0;
        panelBox.visible = true;
    }
    _setPanelSolidDarkStyle(false);
    _setPanelTrackFullscreen(true);
    try { Main.layoutManager?._updateVisibility?.(); } catch (_) {}
    _panelRevealed = false;
    _panelHiding = false;

    if (typeof onComplete === 'function') {
        try { onComplete(targetRect); } catch (_) {}
    }

    _queueRecomputeFullscreen();
}
function _leaveFullscreen(win, targetRect, onComplete = null) {
    _startMenubarDockUnfullscreenAnim();
    const animGen = (win._macFsAnimGen = (win._macFsAnimGen || 0) + 1);
    if (targetRect) {
        try {
            win.unmake_fullscreen();
            win.unmaximize();
            win.move_resize_frame(true, targetRect.x, targetRect.y, targetRect.width, targetRect.height);
        } catch (_) {}
    }
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 700, () => {
        _finishUnfullscreenTransition(win, onComplete, targetRect, animGen);
        return GLib.SOURCE_REMOVE;
    });
}

export function animateExitFullscreen(win, onComplete = null, targetRectOverride = null) {
    if (!win || win.window_type !== Meta.WindowType.NORMAL)
        return;
    if (win._macExitingFullscreen)
        return;

    const actor = win.get_compositor_private();
    if (!actor) {
        try {
            win.unmake_fullscreen();
            win.unmaximize();
        } catch (_) {}
        if (typeof onComplete === 'function') onComplete();
        return;
    }

    win._macExitingFullscreen = true;
    _restoreShrunkActors(false);

    const monIndex = win.get_monitor();
    const mon = Main.layoutManager.monitors[monIndex] || Main.layoutManager.primaryMonitor;
    const wa = Main.layoutManager.getWorkAreaForMonitor(monIndex);

    let targetRect = targetRectOverride || win._macFullscreenFromRect;
    const isTooLarge = targetRect && targetRect.width >= wa.width - 8 && targetRect.height >= wa.height - 8;
    if (!targetRect || targetRect.width < 200 || targetRect.height < 150 || (!targetRectOverride && isTooLarge)) {
        const defaultW = Math.min(1280, Math.round(mon.width * 0.75));
        const defaultH = Math.min(800, Math.round(mon.height * 0.75));
        targetRect = {
            x: Math.round(mon.x + (mon.width - defaultW) / 2),
            y: Math.round(wa.y + Math.max(20, (wa.height - defaultH) / 2)),
            width: defaultW,
            height: defaultH,
        };
    }

    _leaveFullscreen(win, targetRect, onComplete);
}

function _animateUnfullscreenFromSizeChange(win) {
    win._macExitingFullscreen = true;
    _restoreShrunkActors(false);
    _leaveFullscreen(win, null);
}

let _dragLeftMenubar = false;

function _onGrabOpBegin(_display, window, op) {
    if (!_enabled || !window || window.window_type !== Meta.WindowType.NORMAL)
        return;

    if (!MOVING_GRAB_OPS.includes(op))
        return;

    _restoreShrunkActors(false);
    _setPanelSolidDarkStyle(false);

    const startedFullscreen = window.is_fullscreen() && !window._macExitingFullscreen;
    _dragLeftMenubar = !startedFullscreen;

    if (startedFullscreen) {
        window._macExitingFullscreen = true;
        const monIndex = window.get_monitor();
        const mon = Main.layoutManager.monitors[monIndex] || Main.layoutManager.primaryMonitor;
        const wa = Main.layoutManager.getWorkAreaForMonitor(monIndex);
        let targetRect = window._macFullscreenFromRect;
        const isTooLarge = targetRect && targetRect.width >= wa.width - 8 && targetRect.height >= wa.height - 8;
        if (!targetRect || targetRect.width < 200 || targetRect.height < 150 || isTooLarge) {
            const defaultW = Math.min(1280, Math.round(mon.width * 0.75));
            const defaultH = Math.min(800, Math.round(mon.height * 0.75));
            targetRect = { width: defaultW, height: defaultH };
        }
        const [px, py] = global.get_pointer();
        const tx = Math.max(wa.x, Math.min(wa.x + wa.width - targetRect.width, Math.round(px - targetRect.width / 2)));
        const ty = Math.max(wa.y, Math.round(py - 16));
        GLib.idle_add(GLib.PRIORITY_HIGH, () => {
            try {
                if (!window || window.is_destroyed?.())
                    return GLib.SOURCE_REMOVE;
                if (window.is_fullscreen())
                    window.unmake_fullscreen();
                if (window.is_maximized())
                    window.unmaximize();
                window.move_resize_frame(true, tx, ty, targetRect.width, targetRect.height);
            } catch (_) {}
            try {
                if (window)
                    window._macExitingFullscreen = false;
            } catch (_) {}
            return GLib.SOURCE_REMOVE;
        });
    }

    _draggingWindow = window;
    _snapWindow = null;

    if (_dragPollTimer) {
        GLib.Source.remove(_dragPollTimer);
        _dragPollTimer = null;
    }

    _dragPollTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
        if (!_enabled || !_draggingWindow) {
            _dragPollTimer = null;
            return GLib.SOURCE_REMOVE;
        }

        try {
            const [px, py] = global.get_pointer();
            const frame = _draggingWindow.get_frame_rect();
            const monitor = _draggingWindow.get_monitor();
            const wa = Main.layoutManager.getWorkAreaForMonitor(monitor);
            const menubarBottom = wa.y;

            if (!_dragLeftMenubar && py > menubarBottom + 24) {
                _dragLeftMenubar = true;
            }

            const isNearMenubar = (globalThis._macTahoeSettings?.get_boolean('drag-to-fill') ?? true) && _dragLeftMenubar && !_draggingWindow._macExitingFullscreen && (frame.y <= menubarBottom + 14 || py <= menubarBottom + 16) && py >= 0;

            if (isNearMenubar) {
                if (!_showingTilePreview) {
                    _showingTilePreview = true;
                    _snapWindow = _draggingWindow;
                    try {
                        const mon = Main.layoutManager.monitors[monitor] || Main.layoutManager.primaryMonitor;
                        const fullRect = { x: mon.x, y: mon.y, width: mon.width, height: mon.height };
                        Main.wm._showTilePreview(global.window_manager, _draggingWindow, fullRect, monitor);
                    } catch (_) {}
                }
            } else if (_showingTilePreview) {
                _showingTilePreview = false;
                _snapWindow = null;
                try {
                    Main.wm._hideTilePreview();
                } catch (_) {}
            }
        } catch (_) {}

        return GLib.SOURCE_CONTINUE;
    });
}

function _onGrabOpEnd(_display, window, _op) {
    _lastDragEndTime = Date.now();

    if (_dragPollTimer) {
        GLib.Source.remove(_dragPollTimer);
        _dragPollTimer = null;
    }

    if (_showingTilePreview) {
        _showingTilePreview = false;
        try {
            Main.wm._hideTilePreview();
        } catch (_) {}

        const targetWin = _snapWindow || window || _draggingWindow;
        if (targetWin && targetWin.window_type === Meta.WindowType.NORMAL) {
            animateEnterFullscreen(targetWin, targetWin.get_frame_rect());
        }
    }

    _draggingWindow = null;
    _snapWindow = null;
}





function _onSizeChange(_wm, actor, whichChange, oldFrameRect) {
    if (!_enabled || !actor) return;
    const win = actor.meta_window;
    if (!win || win.window_type !== Meta.WindowType.NORMAL) return;

    if (whichChange === Meta.SizeChange.FULLSCREEN) {
        if (!win._macFullscreenFromRect && oldFrameRect && oldFrameRect.width >= 200 && oldFrameRect.height >= 150) {
            win._macFullscreenFromRect = {
                x: oldFrameRect.x,
                y: oldFrameRect.y,
                width: oldFrameRect.width,
                height: oldFrameRect.height,
            };
        }
        _queueRecomputeFullscreen();
        return;
    }

    if (whichChange === Meta.SizeChange.UNFULLSCREEN) {
        if (win._macExitingFullscreen) {
            return;
        }
        _animateUnfullscreenFromSizeChange(win);
        return;
    }

    if (win._macExitingFullscreen) {
        return;
    }

    try {
        actor.remove_all_transitions();
        actor.translation_y = 0;
        actor.scale_y = 1.0;
        _shrunkActors.delete(actor);
    } catch (_) {}

    if (whichChange === Meta.SizeChange.UNMAXIMIZE) {
        _restoreShrunkActors(false);
        _queueRecomputeFullscreen();
        return;
    }

    if (whichChange === Meta.SizeChange.MAXIMIZE) {
        _restoreShrunkActors(false);
        _queueRecomputeFullscreen();
        return;
    }

    _queueRecomputeFullscreen();
}




function _cancelPanelHide() {
    if (_panelHideTimer) {
        GLib.Source.remove(_panelHideTimer);
        _panelHideTimer = null;
    }
}

function _cancelDockHide() {
    if (_dockHideTimer) {
        GLib.Source.remove(_dockHideTimer);
        _dockHideTimer = null;
    }
}

function _startFullscreenWatcher() {
    if (_fullscreenWatcherTimer) return;

    _fullscreenWatcherTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
        if (!_enabled || !_hasFullscreen) {
            _fullscreenWatcherTimer = null;
            _fsDragState = null;
            return GLib.SOURCE_REMOVE;
        }

        try {
            if (_installerOwnsFullscreen()) {
                _fsDragState = null;
                return GLib.SOURCE_CONTINUE;
            }
            const [px, py, mask] = global.get_pointer();
            const isLmbDown = (mask & Clutter.ModifierType.BUTTON1_MASK) !== 0;
            const primaryMonitor = Main.layoutManager.primaryMonitor;
            const panelHeight = _getPanelHeight();


            if (isLmbDown) {
                if (!_fsDragState) {

                    const maxHeaderY = (_panelRevealed ? panelHeight : 0) + 75;
                    if (py >= 0 && py <= maxHeaderY) {
                        _fsDragState = {
                            startX: px,
                            startY: py,
                            isDragging: false,
                            win: null,
                            offsetX: 0,
                            offsetY: 0,
                        };
                    }
                } else if (!_fsDragState.isDragging) {
                    const dy = py - _fsDragState.startY;
                    const dx = px - _fsDragState.startX;

                    if (dy > 12 || Math.hypot(dx, dy) > 16) {
                        const ws = global.workspace_manager?.get_active_workspace();
                        let win = global.display.focus_window;
                        if (!win || !win.is_fullscreen() || win.window_type !== Meta.WindowType.NORMAL) {
                            win = ws?.list_windows?.().find(w => !w.minimized && w.is_fullscreen() && w.window_type === Meta.WindowType.NORMAL);
                        }
                        if (win && win.is_fullscreen() && !win._macExitingFullscreen) {
                            _fsDragState.isDragging = true;
                            _fsDragState.win = win;


                            _restoreShrunkActors(false);
                            _cancelPanelHide();
                            _cancelDockHide();

                            const mon = Main.layoutManager.monitors[win.get_monitor()] || primaryMonitor;
                            const wa = Main.layoutManager.getWorkAreaForMonitor(mon.index);
                            const saved = win._macFullscreenFromRect;
                            const hasWindowedSaved = saved && saved.width >= 300 && saved.height >= 200 &&
                                (saved.width < wa.width - 8 || saved.height < wa.height - 8);
                            const targetW = hasWindowedSaved ? saved.width : Math.min(1280, Math.round(mon.width * 0.75));
                            const targetH = hasWindowedSaved ? saved.height : Math.min(800, Math.round(mon.height * 0.75));
                            const targetX = Math.max(mon.x, Math.min(px - Math.round(targetW / 2), mon.x + mon.width - targetW));
                            const targetY = Math.max(wa.y + 8, py - 24);
                            const dragTargetRect = { x: targetX, y: targetY, width: targetW, height: targetH };

                            _fsDragState.offsetX = Math.round(targetW / 2);
                            _fsDragState.offsetY = 24;

                            animateExitFullscreen(win, (rect) => {
                                if (_fsDragState && _fsDragState.win === win) {
                                    const frame = rect || win.get_frame_rect();
                                    _fsDragState.offsetX = Math.min(Math.max(px - frame.x, 60), Math.max(frame.width - 60, 60));
                                    _fsDragState.offsetY = 24;
                                }
                            }, dragTargetRect);
                        } else {
                            _fsDragState = null;
                        }
                    }
                } else if (_fsDragState.isDragging && _fsDragState.win) {

                    const targetX = px - _fsDragState.offsetX;
                    const targetY = py - _fsDragState.offsetY;
                    try { _fsDragState.win.move_frame(true, targetX, targetY); } catch (_) {}
                }
            } else {
                if (_fsDragState) {
                    if (_fsDragState.isDragging && _fsDragState.win) {
                        const win = _fsDragState.win;
                        const wa = Main.layoutManager.getWorkAreaForMonitor(primaryMonitor.index);
                        const menubarBottom = wa.y;
                        const snapY = (_fsDragState.startY <= panelHeight)
                            ? Math.max(16, Math.round(menubarBottom * 0.6))
                            : menubarBottom + 16;

                        if (py <= snapY && py >= 0) {
                            animateEnterFullscreen(win, win.get_frame_rect());
                        }
                        _queueRecomputeFullscreen();
                    }
                    _fsDragState = null;
                }
            }


            if (!_fsDragState?.isDragging) {
                if (py <= 2 && !_panelRevealed && (Date.now() - _lastDragEndTime > 300)) {
                    _showPanelAnimated();
                }
                if (py >= primaryMonitor.y + primaryMonitor.height - 3 && !_dockRevealed) {
                    _showDockAnimated();
                }
            }


            if (_panelRevealed && (!_fsDragState || !_fsDragState.isDragging)) {
                if (py <= panelHeight + 8) {
                    _cancelPanelHide();
                } else if (!_isAnyPanelMenuOpen() && !_panelHideTimer) {
                    _panelHideTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, LEAVE_DEBOUNCE_MS, () => {
                        _panelHideTimer = null;
                        if (!_enabled) return GLib.SOURCE_REMOVE;
                        const [, currY] = global.get_pointer();
                        if (currY > panelHeight + 8 && !_isAnyPanelMenuOpen()) {
                            _hidePanelAnimated();
                        }
                        return GLib.SOURCE_REMOVE;
                    });
                }
            }


            if (_dockRevealed && (!_fsDragState || !_fsDragState.isDragging)) {
                const dockHeight = 95;
                const dockTop = primaryMonitor.y + primaryMonitor.height - dockHeight - 20;
                if (py >= dockTop) {
                    _cancelDockHide();
                } else if (!_isAnyDockPopupOpen() && !_dockHideTimer) {
                    _dockHideTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, LEAVE_DEBOUNCE_MS, () => {
                        _dockHideTimer = null;
                        if (!_enabled) return GLib.SOURCE_REMOVE;
                        const [, currY] = global.get_pointer();
                        if (currY < dockTop && !_isAnyDockPopupOpen()) {
                            _hideDockAnimated();
                        }
                        return GLib.SOURCE_REMOVE;
                    });
                }
            }
        } catch (_) {}

        return GLib.SOURCE_CONTINUE;
    });
}

function _showPanelAnimated() {
    // The bar rides with its desktop while the spaces slide
    if (Main.wm._workspaceAnimation?._switchData)
        return;
    if (_installerOwnsFullscreen()) return;
    if (!_enabled) return;
    if (_panelRevealed && !_panelHiding) return;
    const panelBox = _getPanelBox();
    if (!panelBox) return;

    _cancelPanelHide();
    _panelHiding = false;
    _setPanelTrackFullscreen(false);
    panelBox.visible = true;
    _panelRevealed = true;


    _setPanelSolidDarkStyle(true);

    const h = _getPanelHeight();
    const primaryMonitor = Main.layoutManager.primaryMonitor;
    const monH = primaryMonitor?.height || 1080;

    panelBox.remove_all_transitions();
    if (panelBox.translation_y === 0 && !_panelHiding) {
        panelBox.translation_y = -h;
    }
    panelBox.ease({
        translation_y: 0,
        duration: PANEL_ANIM_MS,
        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        onComplete: () => {
            panelBox.translation_y = 0;
        },
    });


    const targetActors = _getFullscreenActors(primaryMonitor.index);
    for (const actor of targetActors) {
        try {
            actor.remove_all_transitions();
            actor.set_pivot_point(0, 0);
            actor.ease({
                translation_y: h,
                scale_y: (monH - h) / monH,
                duration: PANEL_ANIM_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
            _shrunkActors.add(actor);
        } catch (_) {}
    }
}

function _hidePanelAnimated() {
    if (!_enabled || !_panelRevealed || _panelHiding) return;
    const panelBox = _getPanelBox();
    if (!panelBox) return;

    _cancelPanelHide();
    _panelHiding = true;

    const h = _getPanelHeight();
    panelBox.remove_all_transitions();
    panelBox.ease({
        translation_y: -h,
        duration: PANEL_ANIM_MS,
        mode: Clutter.AnimationMode.EASE_IN_QUAD,
        onComplete: () => {
            _panelRevealed = false;
            _panelHiding = false;
            panelBox.translation_y = 0;
            _setPanelSolidDarkStyle(false);
            _setPanelTrackFullscreen(true);
            Main.layoutManager?._updateVisibility?.();
        },
    });


    _restoreShrunkActors(true);
}

function _showDockAnimated() {
    if (_installerOwnsFullscreen()) return;
    if (!_enabled || _dockRevealed) return;
    const dc = _getDockContainer();
    if (!dc) return;

    _cancelDockHide();
    _dockRevealed = true;
    try {
        if (typeof dc._animateIn === 'function')
            dc._animateIn(DOCK_ANIM_MS, 0);
    } catch (_) {}
}

function _hideDockAnimated() {
    if (!_enabled) return;
    const dc = _getDockContainer();
    if (!dc) return;

    _cancelDockHide();
    try {
        if (typeof dc._animateOut === 'function')
            dc._animateOut(DOCK_ANIM_MS, 0);
    } catch (_) {}
    _dockRevealed = false;
}





function _createEdgeTriggers() {
    _destroyEdgeTriggers();

    const monitor = Main.layoutManager.primaryMonitor;
    if (!monitor) return;


    _topTriggerActor = new Clutter.Actor({
        name: 'mac-top-edge-hover',
        reactive: true,
        x: monitor.x,
        y: monitor.y,
        width: monitor.width,
        height: EDGE_TRIGGER_PX,
        opacity: 0,
    });
    _topTriggerActor.connect('enter-event', () => {
        if (_hasFullscreen && (Date.now() - _lastDragEndTime > 300))
            _showPanelAnimated();
    });


    _bottomTriggerActor = new Clutter.Actor({
        name: 'mac-bottom-edge-hover',
        reactive: true,
        x: monitor.x,
        y: monitor.y + monitor.height - EDGE_TRIGGER_PX,
        width: monitor.width,
        height: EDGE_TRIGGER_PX,
        opacity: 0,
    });
    _bottomTriggerActor.connect('enter-event', () => {
        if (_hasFullscreen)
            _showDockAnimated();
    });

    try {
        Main.layoutManager.addChrome(_topTriggerActor, { affectsStruts: false, trackFullscreen: false });
        Main.layoutManager.addChrome(_bottomTriggerActor, { affectsStruts: false, trackFullscreen: false });
    } catch (_) {}
}

function _destroyEdgeTriggers() {
    if (_topTriggerActor) {
        try { Main.layoutManager.removeChrome(_topTriggerActor); } catch (_) {}
        try { _topTriggerActor.destroy(); } catch (_) {}
        _topTriggerActor = null;
    }
    if (_bottomTriggerActor) {
        try { Main.layoutManager.removeChrome(_bottomTriggerActor); } catch (_) {}
        try { _bottomTriggerActor.destroy(); } catch (_) {}
        _bottomTriggerActor = null;
    }
}

function _queueRecomputeFullscreen() {
    if (_recomputeIdleId) return;
    _recomputeIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
        _recomputeIdleId = null;
        if (!_enabled) return GLib.SOURCE_REMOVE;
        _recomputeFullscreen();
        return GLib.SOURCE_REMOVE;
    });
}

function _recomputeFullscreen() {
    let hasFS = false;
    try {
        const ws = global.workspace_manager?.get_active_workspace();
        if (ws) {
            const windows = ws.list_windows?.() || [];
            hasFS = windows.some(w => !w.minimized && w.is_fullscreen() && w.window_type === Meta.WindowType.NORMAL);
        }
        if (!hasFS) {
            hasFS = global.display.get_monitor_in_fullscreen(Main.layoutManager.primaryIndex);
        }
    } catch (_) {}

    _hasFullscreen = hasFS;

    if (hasFS) {
        if (_installerOwnsFullscreen()) {
            _destroyEdgeTriggers();
            _cancelPanelHide();
            _cancelDockHide();
            _restoreShrunkActors(false);
            _panelRevealed = false;
            _panelHiding = false;
            const panelBox = _getPanelBox();
            if (panelBox) {
                panelBox.remove_all_transitions();
                panelBox.translation_y = 0;
                panelBox.hide();
            }
            _setPanelSolidDarkStyle(false);
            _setPanelTrackFullscreen(true);
            return;
        }
        if (!_topTriggerActor || !_bottomTriggerActor)
            _createEdgeTriggers();
        _startFullscreenWatcher();


        _hideDockAnimated();


        if (!Main.overview?.visible && !_isAnyPanelMenuOpen() && !_panelRevealed) {
            _cancelPanelHide();
            _panelHiding = false;
            _setPanelSolidDarkStyle(false);
            const panelBox = _getPanelBox();
            if (panelBox) {
                panelBox.remove_all_transitions();
                panelBox.translation_y = 0;
                panelBox.visible = false;
            }
            _setPanelTrackFullscreen(true);
            try { Main.layoutManager?._updateVisibility?.(); } catch (_) {}
        }


        for (const actor of _shrunkActors) {
            try {
                const win = actor.meta_window;
                if (!win || !win.is_fullscreen() || win.minimized) {
                    actor.remove_all_transitions();
                    actor.translation_y = 0;
                    actor.scale_y = 1.0;
                    _shrunkActors.delete(actor);
                }
            } catch (_) {
                _shrunkActors.delete(actor);
            }
        }
    } else {
        _destroyEdgeTriggers();
        _cancelPanelHide();
        _cancelDockHide();

        if (_fullscreenWatcherTimer) {
            GLib.Source.remove(_fullscreenWatcherTimer);
            _fullscreenWatcherTimer = null;
        }


        _restoreShrunkActors(false);

        if (!_isUnfullscreenAnimating) {
            const panelBox = _getPanelBox();
            if (panelBox) {
                panelBox.remove_all_transitions();
                panelBox.translation_y = 0;
                panelBox.visible = true;
            }
            _setPanelSolidDarkStyle(false);
            _setPanelTrackFullscreen(true);
            try { Main.layoutManager?._updateVisibility?.(); } catch (_) {}
            _panelRevealed = false;
            _panelHiding = false;

            const dc = _getDockContainer();
            if (dc && typeof dc._animateIn === 'function') {
                try { dc._animateIn(0.3, 0.1); } catch (_) {}
            }
            _dockRevealed = false;
        }
    }
}





export function enable() {
    if (_enabled) return;
    _enabled = true;

    globalThis._macWindowManagement = {
        animateEnterFullscreen,
        animateExitFullscreen,
    };


    try {
        _signals.push([global.display, global.display.connect('grab-op-begin', _onGrabOpBegin)]);
        _signals.push([global.display, global.display.connect('grab-op-end', _onGrabOpEnd)]);
        _signals.push([global.display, global.display.connect('in-fullscreen-changed', () => _queueRecomputeFullscreen())]);
        _signals.push([global.display, global.display.connect('notify::focus-window', () => _queueRecomputeFullscreen())]);
        _signals.push([global.window_manager, global.window_manager.connect('size-change', _onSizeChange)]);
        _signals.push([global.workspace_manager, global.workspace_manager.connect('active-workspace-changed', () => _queueRecomputeFullscreen())]);
        _signals.push([Main.overview, Main.overview.connect('showing', () => {
            _cancelPanelHide();
            _cancelDockHide();
            _restoreShrunkActors(false);
            _setPanelSolidDarkStyle(false);
            const panelBox = _getPanelBox();
            if (panelBox) {
                panelBox.remove_all_transitions();
                panelBox.translation_y = 0;
            }
            _setPanelTrackFullscreen(false);
        })]);
        _signals.push([Main.overview, Main.overview.connect('hiding', () => {
            if (_hasFullscreen && !_isAnyPanelMenuOpen()) {
                _cancelPanelHide();
                _panelRevealed = false;
                _panelHiding = false;
                _setPanelSolidDarkStyle(false);
                const panelBox = _getPanelBox();
                if (panelBox) {
                    panelBox.remove_all_transitions();
                    panelBox.translation_y = 0;
                    panelBox.visible = false;
                }
                _setPanelTrackFullscreen(true);
                try { Main.layoutManager?._updateVisibility?.(); } catch (_) {}
            }
        })]);
        _signals.push([Main.overview, Main.overview.connect('hidden', () => _queueRecomputeFullscreen())]);
        _signals.push([Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => {
            if (_hasFullscreen)
                _createEdgeTriggers();
        })]);
    } catch (e) {
        console.warn(`[macWindowManagement] connect error: ${e}`);
    }

    _queueRecomputeFullscreen();
    _enableGlobalWindowCorners();
}

// Measured on a macOS Tahoe window: a continuous (superellipse) corner that
// reads like a 16 px circle, with a one pixel light rim and a dark hairline
const _WINDOW_CORNER_RADIUS_PX = 20.0;
const _WINDOW_CORNER_DECL = `
uniform float buf_w;
uniform float buf_h;
uniform float frame_x;
uniform float frame_y;
uniform float frame_w;
uniform float frame_h;
uniform float corner_r;
`;
const _WINDOW_CORNER_BODY = `
vec2 uv = cogl_tex_coord_in[0].st;
if (corner_r > 0.5 && frame_w > 1.0 && frame_h > 1.0) {
    // Clutter renders the actor into a texture that starts 2 px earlier and is 3 px larger
    vec2 px = uv * vec2(buf_w + 3.0, buf_h + 3.0) - vec2(2.0);
    vec2 halfSize = vec2(frame_w, frame_h) * 0.5;
    vec2 p = px - (vec2(frame_x, frame_y) + halfSize);
    float r = min(corner_r, min(halfSize.x, halfSize.y));
    vec2 q = abs(p) - halfSize + vec2(r);
    float dist = max(q.x, q.y) - r;
    if (q.x > 0.0 && q.y > 0.0) {
        vec2 e = pow(q, vec2(1.6));
        float len = pow(e.x * q.x + e.y * q.y, 1.0 / 2.6);
        dist = (len - r) * pow(len, 1.6) / max(length(e), 0.0001);
    }
    // Window pixels in one pixel of the screen: more than one in the overview
    float step_px = max(length(vec2(dFdx(p.x), dFdy(p.y))) * 0.7071, 1.0);
    if (dist > -2.0 * step_px) {
        float inside = clamp(0.5 - dist / step_px, 0.0, 1.0);
        float rim = clamp(1.0 - abs(dist + 0.5) / step_px, 0.0, 1.0) * inside / step_px;
        float light = mix(0.21, 0.29, clamp(-p.y / halfSize.y * 4.0 - 3.0, 0.0, 1.0));
        vec4 body = cogl_color_out;
        body.rgb = mix(body.rgb, vec3(body.a), rim * light);
        vec4 around = vec4(0.0);
        if (frame_x > 0.5 || frame_y > 0.5) {
            // The notch and the first pixels around it take the shadow found just outside
            around = cogl_color_out;
            if (dist < 3.0 || (abs(p.x) <= halfSize.x && abs(p.y) <= halfSize.y)) {
                vec2 off = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
                // The shadow of the two nearest straight sides: beyond the corner itself it
                // is much weaker, which left a white arc over light backgrounds
                bool corner = q.x > 0.0 && q.y > 0.0;
                vec2 side = halfSize - vec2(r);
                vec2 to = halfSize + vec2(frame_x + 2.0, frame_y + 2.0);
                vec2 size = vec2(buf_w + 3.0, buf_h + 3.0);
                vec2 at_x = vec2(off.x * (halfSize.x + 2.5), corner ? off.y * side.y : p.y);
                vec2 at_y = vec2(corner ? off.x * side.x : p.x, off.y * (halfSize.y + 2.5));
                // A jump in the coordinates would pick a far too small mipmap
                float shade_x = textureLod(cogl_sampler0, clamp((at_x + to) / size, 0.0, 1.0), 0.0).a;
                float shade_y = textureLod(cogl_sampler0, clamp((at_y + to) / size, 0.0, 1.0), 0.0).a;
                float turn = corner ? q.y / (q.x + q.y) : (q.x > q.y ? 0.0 : 1.0);
                float shade = mix(shade_x, shade_y, turn);
                if (corner) {
                    vec2 tip = off * (halfSize + vec2(2.5));
                    float shade_tip = textureLod(cogl_sampler0, clamp((tip + to) / size, 0.0, 1.0), 0.0).a;
                    shade = mix(shade, shade_tip, clamp(dist / (r * 0.33 + 3.5), 0.0, 1.0));
                }
                around = vec4(0.0, 0.0, 0.0, shade);
            }
            float line = clamp(1.0 - abs(dist - 0.5) / step_px, 0.0, 1.0) * 0.45 / step_px;
            around = around * (1.0 - line) + vec4(0.0, 0.0, 0.0, line);
        }
        cogl_color_out = mix(around, body, inside);
    }
}
`;

export function createWindowCornerEffect() {
    if (Clutter.ShaderEffect.prototype.set_shader_source) {
        if (!globalThis.__macWindowCornerShaderClass) {
            const shaderSrc = `
                uniform sampler2D tex;
                ${_WINDOW_CORNER_DECL}
                void main() {
                    vec4 c = texture2D(tex, cogl_tex_coord_in[0].st);
                    ${_WINDOW_CORNER_BODY.replace(/cogl_color_out/g, 'c')}
                    cogl_color_out = c;
                }
            `;
            try {
                globalThis.__macWindowCornerShaderClass = GObject.registerClass(
                class MacGlobalWindowCornerEffect extends Clutter.ShaderEffect {
                    constructor() {
                        super();
                        this.set_shader_source(shaderSrc);
                    }
                });
            } catch (_dupErr) {
                globalThis.__macWindowCornerShaderClass = GObject.registerClass({
                    GTypeName: `MacGlobalWindowCornerEffect_${Date.now()}`,
                }, class extends Clutter.ShaderEffect {
                    constructor() {
                        super();
                        this.set_shader_source(shaderSrc);
                    }
                });
            }
        }
        return new globalThis.__macWindowCornerShaderClass();
    }
    if (!globalThis.__macWindowCornerClass) {
        // Clutter draws the result of an effect with the nearest pixel, which is
        // right only at full size. In the overview and in every window animation
        // the window is scaled, and the letters lost their strokes.
        globalThis.__macWindowCornerClass = GObject.registerClass({
            GTypeName: `MacWindowCorner_${Date.now()}`,
        }, class extends Clutter.ShaderEffect {
            vfunc_get_static_snippet() {
                return Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, _WINDOW_CORNER_DECL, _WINDOW_CORNER_BODY);
            }
        });
    }
    const effect = new globalThis.__macWindowCornerClass();
    _smoothEffects.add(effect);
    _queueSmoothing();
    return effect;
}

// The filter belongs to the pipeline, which Clutter makes anew when the window
// changes its size. Setting it on these occasions costs nothing per frame.
const _smoothEffects = new Set();
let _smoothId = 0;
let _smoothFor = [];

function _smoothNow() {
    const min = Main.overview.visible ? Cogl.PipelineFilter.LINEAR_MIPMAP_LINEAR : Cogl.PipelineFilter.LINEAR;
    for (const effect of _smoothEffects) {
        try {
            if (effect.get_actor())
                effect.get_pipeline()?.set_layer_filters(0, min, Cogl.PipelineFilter.LINEAR);
            else
                _smoothEffects.delete(effect);
        } catch (_) {
            _smoothEffects.delete(effect);
        }
    }
}

function _queueSmoothing() {
    if (_smoothId)
        return;
    // after the frame that makes the new pipeline
    _smoothId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 34, () => {
        _smoothId = 0;
        _smoothNow();
        return GLib.SOURCE_REMOVE;
    });
}

function _followOverview(on) {
    for (const id of _smoothFor)
        Main.overview.disconnect(id);
    _smoothFor = on ? ['showing', 'shown', 'hidden'].map(s => Main.overview.connect(s, () => {
        _smoothNow();
        _queueSmoothing();
    })) : [];
    if (!on && _smoothId) {
        GLib.source_remove(_smoothId);
        _smoothId = 0;
    }
}

const _cornerTrackedActors = new Map();
let _cornerWmSignals = [];

function _isCornerTargetWindow(win) {
    if (!win) return false;
    const wtype = win.get_window_type?.();
    if (wtype !== Meta.WindowType.NORMAL && wtype !== Meta.WindowType.DIALOG)
        return false;
    const appId = (win.get_gtk_application_id?.() || '').toLowerCase();
    const wmClass = (win.get_wm_class?.() || '').toLowerCase();
    if (appId === 'com.rastersoft.ding' || wmClass === 'com.rastersoft.ding')
        return false;
    return true;
}

export function setCornerFloatUniform(effect, name, value) {
    const v = new GObject.Value();
    v.init(GObject.TYPE_FLOAT);
    v.set_float(value);
    effect.set_uniform_value(name, v);
}

function _syncActorCornerEffect(actor) {
    const entry = _cornerTrackedActors.get(actor);
    if (!entry) return;
    const win = actor.meta_window;
    if (!win || !entry.effect) return;
    const isMax = (typeof win.is_maximized === 'function' && win.is_maximized()) ||
        (win.maximized_horizontally && win.maximized_vertically);
    const isFs = typeof win.is_fullscreen === 'function' && win.is_fullscreen();
    const isTiled = !!(win.get_tile_match?.());
    const buf = win.get_buffer_rect?.();
    const frm = win.get_frame_rect?.();
    if (!buf || !frm || buf.width <= 0 || buf.height <= 0 || frm.width <= 0 || frm.height <= 0)
        return;

    // Windows with a sidebar and toolbar are rounder in Tahoe: 26 pt, which this curve meets at 32.5
    const toolbar = win.get_wm_class?.() === 'org.gnome.Settings';
    const r = (isMax || isFs || isTiled) ? 0.0 : toolbar ? 32.5 : _WINDOW_CORNER_RADIUS_PX;
    const e = entry.effect;
    try {
        setCornerFloatUniform(e, 'buf_w', buf.width);
        setCornerFloatUniform(e, 'buf_h', buf.height);
        setCornerFloatUniform(e, 'frame_x', frm.x - buf.x);
        setCornerFloatUniform(e, 'frame_y', frm.y - buf.y);
        setCornerFloatUniform(e, 'frame_w', frm.width);
        setCornerFloatUniform(e, 'frame_h', frm.height);
        setCornerFloatUniform(e, 'corner_r', r);
    } catch (_) {}
    _queueSmoothing();
}

function _attachCornerEffect(actor) {
    if (!actor || _cornerTrackedActors.has(actor))
        return;
    const win = actor.meta_window;
    if (!_isCornerTargetWindow(win))
        return;
    let effect = null;
    try {
        effect = createWindowCornerEffect();
        actor.add_effect_with_name('mac-global-window-corners', effect);
    } catch (e) {
        return;
    }
    const sigs = [];
    const sync = () => _syncActorCornerEffect(actor);
    try {
        sigs.push([actor, actor.connect('notify::allocation', sync)]);
        sigs.push([win, win.connect('notify::maximized-horizontally', sync)]);
        sigs.push([win, win.connect('notify::maximized-vertically', sync)]);
        sigs.push([win, win.connect('notify::fullscreen', sync)]);
        sigs.push([win, win.connect('size-changed', sync)]);
        sigs.push([actor, actor.connect('destroy', () => _detachCornerEffect(actor))]);
    } catch (_) {}
    _cornerTrackedActors.set(actor, { effect, sigs });
    sync();
}

function _detachCornerEffect(actor) {
    const entry = _cornerTrackedActors.get(actor);
    if (!entry) return;
    _cornerTrackedActors.delete(actor);
    for (const [obj, id] of entry.sigs) {
        try { obj.disconnect(id); } catch (_) {}
    }
    try {
        if (entry.effect && typeof actor.remove_effect === 'function')
            actor.remove_effect(entry.effect);
    } catch (_) {}
}

function _enableGlobalWindowCorners() {
    try {
        _followOverview(true);
        const actors = global.compositor?.get_window_actors?.() ?? global.get_window_actors?.() ?? [];
        for (const a of actors)
            _attachCornerEffect(a);
        _cornerWmSignals.push([global.window_manager, global.window_manager.connect('map', (_wm, actor) => {
            _attachCornerEffect(actor);
        })]);
        _cornerWmSignals.push([global.window_manager, global.window_manager.connect('size-change', (_wm, actor) => {
            _syncActorCornerEffect(actor);
        })]);
        _cornerWmSignals.push([global.window_manager, global.window_manager.connect('size-changed', (_wm, actor) => {
            _syncActorCornerEffect(actor);
        })]);
    } catch (e) {
        console.warn(`[macWindowManagement] global corners error: ${e}`);
    }
}

function _disableGlobalWindowCorners() {
    _followOverview(false);
    for (const [obj, id] of _cornerWmSignals) {
        try { obj.disconnect(id); } catch (_) {}
    }
    _cornerWmSignals = [];
    for (const actor of [..._cornerTrackedActors.keys()])
        _detachCornerEffect(actor);
}

export function disable() {
    _enabled = false;
    _disableGlobalWindowCorners();

    if (globalThis._macWindowManagement) {
        delete globalThis._macWindowManagement;
    }

    if (_recomputeIdleId) {
        GLib.Source.remove(_recomputeIdleId);
        _recomputeIdleId = null;
    }
    if (_dragPollTimer) {
        GLib.Source.remove(_dragPollTimer);
        _dragPollTimer = null;
    }
    if (_fullscreenWatcherTimer) {
        GLib.Source.remove(_fullscreenWatcherTimer);
        _fullscreenWatcherTimer = null;
    }
    _cancelPanelHide();
    _cancelDockHide();

    if (_showingTilePreview) {
        try { Main.wm._hideTilePreview(); } catch (_) {}
        _showingTilePreview = false;
    }

    _destroyEdgeTriggers();
    _restoreShrunkActors(false);
    _setPanelSolidDarkStyle(false);


    for (const [obj, id] of _signals) {
        try { obj.disconnect(id); } catch (_) {}
    }
    _signals = [];


    const panelBox = _getPanelBox();
    if (panelBox) {
        panelBox.remove_all_transitions();
        panelBox.translation_y = 0;
        panelBox.visible = true;
    }
    _setPanelTrackFullscreen(true);
    try { Main.layoutManager?._updateVisibility?.(); } catch (_) {}


    const dc = _getDockContainer();
    if (dc && typeof dc._animateIn === 'function') {
        try { dc._animateIn(0.3, 0.1); } catch (_) {}
    }

    _draggingWindow = null;
    _snapWindow = null;
    _hasFullscreen = false;
    _isUnfullscreenAnimating = false;
    _panelRevealed = false;
    _panelHiding = false;
    _dockRevealed = false;
    _fsDragState = null;
}
