/* SPDX-License-Identifier: GPL-3.0-or-later */
/* macOS Tahoe look of System Settings: coloured sidebar tiles, floating glass
 * sidebar, grouped cards, and the "Desktop & Dock" page. Included by
 * libmac_settings.c. */

static gboolean tahoe_ru(void) { return g_strcmp0(mac_get_locale(), "ru") == 0; }
#define T_(ru, en) (tahoe_ru() ? (ru) : (en))

typedef struct { const char *id, *icon, *top, *bottom, *ru, *en; } TahoePanel;
static const TahoePanel TAHOE_PANELS[] = {
    { "wifi", "network-wireless-symbolic", "#4aa3ff", "#0a72f5", "Wi-Fi", "Wi-Fi" },
    { "bluetooth", "bluetooth-active-symbolic", "#4aa3ff", "#0a72f5", "Bluetooth", "Bluetooth" },
    { "network", "network-workgroup-symbolic", "#4aa3ff", "#0a72f5", "Сеть", "Network" },
    { "wwan", "network-cellular-signal-excellent-symbolic", "#5edb74", "#28b745", "Сотовые данные", "Cellular" },
    { "power", "battery-full-symbolic", "#5edb74", "#28b745", "Энергия", "Energy" },
    { "system", "emblem-system-symbolic", "#a5a5ab", "#76767c", "Основные", "General" },
    { "universal-access", "preferences-desktop-accessibility-symbolic", "#4aa3ff", "#0a72f5", "Универсальный доступ", "Accessibility" },
    { "background", "preferences-desktop-appearance-symbolic", "#4a4a4e", "#161618", "Внешний вид", "Appearance" },
    { "mac-styling", "view-reveal-symbolic", "#6fd0e8", "#2a9fc4", "Liquid Glass", "Liquid Glass" },
    { "dock", "view-app-grid-symbolic", "#4a4a4e", "#161618", "Рабочий стол и Dock", "Desktop & Dock" },
    { "multitasking", "view-restore-symbolic", "#7b7bf0", "#5452d6", "Mission Control", "Mission Control" },
    { "display", "video-display-symbolic", "#4aa3ff", "#0a72f5", "Мониторы", "Displays" },
    { "search", "system-search-symbolic", "#4aa3ff", "#0a72f5", "Spotlight", "Spotlight" },
    { "widgets", "view-grid-symbolic", "#6fd0e8", "#2a9fc4", "Виджеты", "Widgets" },
    { "notifications", "preferences-system-notifications-symbolic", "#ff6b62", "#f5362b", "Уведомления", "Notifications" },
    { "sound", "audio-volume-high-symbolic", "#ff6b8b", "#f52d59", "Звук", "Sound" },
    { "wellbeing", "preferences-system-time-symbolic", "#7b7bf0", "#5452d6", "Экранное время", "Screen Time" },
    { "privacy", "preferences-system-privacy-symbolic", "#4aa3ff", "#0a72f5", "Конфиденциальность и безопасность", "Privacy & Security" },
    { "online-accounts", "goa-panel-symbolic", "#4aa3ff", "#0a72f5", "Учётные записи интернета", "Internet Accounts" },
    { "keyboard", "input-keyboard-symbolic", "#a5a5ab", "#76767c", "Клавиатура", "Keyboard" },
    { "mouse", "input-mouse-symbolic", "#a5a5ab", "#76767c", "Мышь и трекпад", "Mouse & Trackpad" },
    { "printers", "printer-symbolic", "#a5a5ab", "#76767c", "Принтеры и сканеры", "Printers & Scanners" },
    { "color", "preferences-color-symbolic", "#ffb04a", "#f5860a", "Цвет", "Color" },
    { "sharing", "preferences-system-sharing-symbolic", "#4aa3ff", "#0a72f5", "Общий доступ", "Sharing" },
    { "applications", "view-app-grid-symbolic", "#4aa3ff", "#0a72f5", "Приложения", "Apps" },
    { "wacom", "input-tablet-symbolic", "#a5a5ab", "#76767c", "Графический планшет", "Graphics Tablet" },
};

static const TahoePanel *tahoe_panel(const char *id) {
    for (gsize i = 0; id && i < G_N_ELEMENTS(TAHOE_PANELS); i++)
        if (g_strcmp0(TAHOE_PANELS[i].id, id) == 0) return &TAHOE_PANELS[i];
    return NULL;
}

static const char *tahoe_panel_title(const char *id) {
    const TahoePanel *p = tahoe_panel(id);
    return p ? T_(p->ru, p->en) : NULL;
}

static double tahoe_panel_rank(const char *id) {
    const TahoePanel *p = tahoe_panel(id);
    return p ? (double)(p - TAHOE_PANELS) : 500.0;
}

/* Icon names differ between themes: keep the panel's own icon when missing. */
static void tahoe_style_row(GtkWidget *row, const char *id) {
    const TahoePanel *p = tahoe_panel(id);
    if (!p || g_object_get_data(G_OBJECT(row), "tahoe_styled")) return;
    g_object_set_data(G_OBJECT(row), "tahoe_styled", GINT_TO_POINTER(1));
    GtkIconTheme *theme = gtk_icon_theme_get_for_display(gdk_display_get_default());
    gboolean image_done = FALSE, label_done = FALSE;
    GQueue q = G_QUEUE_INIT;
    g_queue_push_tail(&q, row);
    while (!g_queue_is_empty(&q)) {
        GtkWidget *w = g_queue_pop_head(&q);
        if (!image_done && GTK_IS_IMAGE(w)) {
            image_done = TRUE;
            if (gtk_icon_theme_has_icon(theme, p->icon))
                gtk_image_set_from_icon_name(GTK_IMAGE(w), p->icon);
            gtk_image_set_pixel_size(GTK_IMAGE(w), 12);
            gtk_widget_add_css_class(w, "tahoe-tile");
            char *cls = g_strdup_printf("tahoe-tile-%s", p->id);
            gtk_widget_add_css_class(w, cls);
            g_free(cls);
        } else if (!label_done && GTK_IS_LABEL(w)) {
            label_done = TRUE;
            gtk_label_set_text(GTK_LABEL(w), T_(p->ru, p->en));
            gtk_label_set_wrap(GTK_LABEL(w), FALSE);
            gtk_label_set_ellipsize(GTK_LABEL(w), PANGO_ELLIPSIZE_END);
            gtk_widget_set_tooltip_text(w, NULL);
        } else {
            for (GtkWidget *c = gtk_widget_get_first_child(w); c; c = gtk_widget_get_next_sibling(c))
                g_queue_push_tail(&q, c);
        }
    }
    g_queue_clear(&q);
}

static void tahoe_init_css(void) {
    static gboolean done = FALSE;
    if (done) return;
    done = TRUE;
    GString *s = g_string_new(NULL);
#define W "window.mac-settings-window "
#define SB W ".mac-settings-sidebar "
#define ROW SB "list.mac-settings-sidebar-list row"
    for (gsize i = 0; i < G_N_ELEMENTS(TAHOE_PANELS); i++) {
        const TahoePanel *p = &TAHOE_PANELS[i];
        g_string_append_printf(s,
            ROW ":not(.mac-settings-account-row) image.tahoe-tile-%s, "
            ROW ":selected:not(.mac-settings-account-row) image.tahoe-tile-%s "
            "{ background: linear-gradient(to bottom, %s, %s); }\n",
            p->id, p->id, p->top, p->bottom);
    }
    g_string_append(s,
        ROW ":not(.mac-settings-account-row) image.tahoe-tile, "
        ROW ":selected:not(.mac-settings-account-row) image.tahoe-tile {"
        "  color: #ffffff; -gtk-icon-size: 12px; min-width: 20px; min-height: 20px;"
        "  padding: 0; margin: 0 2px 0 0; border-radius: 5.5px;"
        "  box-shadow: inset 0 0.5px 0 rgba(255,255,255,0.28), 0 0.5px 1px rgba(0,0,0,0.25); }\n"
        ROW " { min-height: 24px; padding: 2px 8px; margin: 1px 10px; border-radius: 8px; }\n"
        ROW ".mac-sidebar-group-start { margin-top: 13px; }\n"
        ROW ".mac-settings-account-row { margin: 2px 10px 4px 10px; }\n"
        ROW ":selected, " ROW ":selected:hover { background-color: @accent_bg_color; border-radius: 8px; }\n"
        ROW ":selected label, " ROW ":selected { color: #ffffff; font-weight: 400; }\n"
        /* floating sidebar plate */
        W "navigation-split-view > widget.sidebar-pane, "
        W "navigation-split-view > widget:first-child {"
        "  margin: 8px 0 8px 8px; border-radius: 18px; border: none; background: none; box-shadow: none; }\n"
        W "navigation-split-view .mac-settings-sidebar {"
        "  border-radius: 18px; border: none; overflow: hidden; }\n"
        "window.mac-settings-window.mac-theme-dark navigation-split-view .mac-settings-sidebar {"
        "  background-color: #20262b; background-image: none;"
        "  box-shadow: inset 0 0 0 1px rgba(255,255,255,0.13); }\n"
        "window.mac-settings-window.mac-theme-light navigation-split-view .mac-settings-sidebar {"
        "  background-color: #f7f8f9; background-image: none;"
        "  box-shadow: inset 0 0 0 1px rgba(0,0,0,0.09); }\n"
        SB "toolbarview, " SB "toolbarview > .top-bar, " SB "toolbarview > .top-bar headerbar, "
        SB "headerbar, " SB "scrolledwindow, " SB "scrolledwindow > viewport, " SB "searchbar, " SB "searchbar > revealer > box {"
        "  background: transparent; background-color: transparent; box-shadow: none; border: none; }\n"
        SB "searchbar entry, " SB "searchbar text, " SB "entry.search {"
        "  border-radius: 9999px; min-height: 28px; }\n"
        /* window and content */
        "window.mac-settings-window.mac-theme-dark, "
        "window.mac-settings-window.mac-theme-dark navigation-split-view, "
        "window.mac-settings-window.mac-theme-dark .mac-settings-content, "
        "window.mac-settings-window.mac-theme-dark .mac-settings-content toolbarview, "
        "window.mac-settings-window.mac-theme-dark navigation-split-view > widget:last-child, "
        "window.mac-settings-window.mac-theme-dark .content-pane, "
        "window.mac-settings-window.mac-theme-dark .mac-settings-content navigation-view, "
        "window.mac-settings-window.mac-theme-dark .mac-settings-content navigation-view-page, "
        "window.mac-settings-window.mac-theme-dark .mac-settings-content scrolledwindow, "
        "window.mac-settings-window.mac-theme-dark .mac-settings-content scrolledwindow > viewport, "
        "window.mac-settings-window.mac-theme-dark .mac-settings-content preferencespage, "
        "window.mac-settings-window.mac-theme-dark .mac-settings-content toolbarview > .top-bar, "
        "window.mac-settings-window.mac-theme-dark .mac-settings-content headerbar {"
        "  background: #292c2f; background-color: #292c2f; }\n"
        "window.mac-settings-window.mac-theme-light, "
        "window.mac-settings-window.mac-theme-light navigation-split-view, "
        "window.mac-settings-window.mac-theme-light .mac-settings-content, "
        "window.mac-settings-window.mac-theme-light .mac-settings-content toolbarview, "
        "window.mac-settings-window.mac-theme-light navigation-split-view > widget:last-child, "
        "window.mac-settings-window.mac-theme-light .content-pane, "
        "window.mac-settings-window.mac-theme-light .mac-settings-content navigation-view, "
        "window.mac-settings-window.mac-theme-light .mac-settings-content navigation-view-page, "
        "window.mac-settings-window.mac-theme-light .mac-settings-content scrolledwindow, "
        "window.mac-settings-window.mac-theme-light .mac-settings-content scrolledwindow > viewport, "
        "window.mac-settings-window.mac-theme-light .mac-settings-content preferencespage, "
        "window.mac-settings-window.mac-theme-light .mac-settings-content toolbarview > .top-bar, "
        "window.mac-settings-window.mac-theme-light .mac-settings-content headerbar {"
        "  background: #ffffff; background-color: #ffffff; border-bottom: none; }\n"
        W ".mac-settings-content list.boxed-list, " W ".mac-settings-content .card {"
        "  border-radius: 14px; border: none; box-shadow: none; }\n"
        "window.mac-settings-window.mac-theme-dark .mac-settings-content list.boxed-list, "
        "window.mac-settings-window.mac-theme-dark .mac-settings-content .card { background-color: #303336; }\n"
        "window.mac-settings-window.mac-theme-light .mac-settings-content list.boxed-list, "
        "window.mac-settings-window.mac-theme-light .mac-settings-content .card { background-color: #f4f4f6; }\n"
        W ".mac-settings-content list.boxed-list > row { background-color: transparent; }\n"
        W ".mac-settings-content row.combo label, " W ".mac-settings-content row .title { font-weight: 400; }\n"
        W ".tahoe-scale-end { font-weight: 400; font-size: 11px; opacity: 0.6; }\n"
        W ".tahoe-dock-page scale { padding: 4px 0; }\n");
#undef W
#undef SB
#undef ROW
    GtkCssProvider *prov = gtk_css_provider_new();
    gtk_css_provider_load_from_string(prov, s->str);
    g_string_free(s, TRUE);
    gtk_style_context_add_provider_for_display(gdk_display_get_default(),
        GTK_STYLE_PROVIDER(prov), GTK_STYLE_PROVIDER_PRIORITY_APPLICATION + 900);
    g_object_unref(prov);
}

/* ---------------------------------------------------------------- Dock page */

#define TAHOE_STAGE "stage-manager@gnome-stage-manager"
#define TAHOE_LAMP "compiz-alike-magic-lamp-effect@hermes83.github.com"

static GSettings *tahoe_settings(const char *id) {
    static GHashTable *cache = NULL;
    if (!cache) cache = g_hash_table_new_full(g_str_hash, g_str_equal, g_free, g_object_unref);
    GSettings *s = g_hash_table_lookup(cache, id);
    if (s) return s;
    GSettingsSchemaSource *src = g_settings_schema_source_get_default();
    GSettingsSchema *schema = src ? g_settings_schema_source_lookup(src, id, TRUE) : NULL;
    if (!schema) {
        /* extensions keep their schemas in their own folder */
        const char *uuid = g_str_has_suffix(id, "dash2dock-motion") ? "dash2dock-motion@unmade.space"
            : g_str_has_suffix(id, "compiz-alike-magic-lamp-effect") ? TAHOE_LAMP
            : g_str_has_suffix(id, "extensions.kiwi") ? "kiwi@kemma"
            : g_str_has_suffix(id, "macw1y-hot-corners") ? "macw1y-hot-corners@local"
            : g_str_has_suffix(id, "stage-manager") ? TAHOE_STAGE : NULL;
        if (uuid) {
            char *dir = g_build_filename(g_get_home_dir(), ".local/share/gnome-shell/extensions", uuid, "schemas", NULL);
            GSettingsSchemaSource *ext = g_settings_schema_source_new_from_directory(dir, src, FALSE, NULL);
            g_free(dir);
            if (ext) {
                schema = g_settings_schema_source_lookup(ext, id, FALSE);
                g_settings_schema_source_unref(ext);
            }
        }
    }
    if (!schema) return NULL;
    s = g_settings_new_full(schema, NULL, NULL);
    g_settings_schema_unref(schema);
    g_hash_table_insert(cache, g_strdup(id), s);
    return s;
}
static GSettings *tahoe_dock(void) { return tahoe_settings("org.gnome.shell.extensions.dash2dock-motion"); }

static AdwPreferencesGroup *tahoe_group(AdwPreferencesPage *page, const char *title) {
    AdwPreferencesGroup *g = ADW_PREFERENCES_GROUP(adw_preferences_group_new());
    if (title) adw_preferences_group_set_title(g, title);
    adw_preferences_page_add(page, g);
    return g;
}

static void tahoe_switch(AdwPreferencesGroup *g, const char *title, GSettings *s, const char *key) {
    if (!s) return;
    GtkWidget *row = adw_switch_row_new();
    adw_preferences_row_set_title(ADW_PREFERENCES_ROW(row), title);
    g_settings_bind(s, key, row, "active", G_SETTINGS_BIND_DEFAULT);
    adw_preferences_group_add(g, row);
}

static GtkWidget *tahoe_scale(const char *title, const char *lo, const char *hi, double min, double max, double step, GtkWidget **row_out) {
    GtkWidget *row = adw_action_row_new();
    adw_preferences_row_set_title(ADW_PREFERENCES_ROW(row), title);
    GtkWidget *col = gtk_box_new(GTK_ORIENTATION_VERTICAL, 0);
    gtk_widget_set_valign(col, GTK_ALIGN_CENTER);
    gtk_widget_set_margin_top(col, 6);
    gtk_widget_set_margin_bottom(col, 6);
    GtkWidget *scale = gtk_scale_new_with_range(GTK_ORIENTATION_HORIZONTAL, min, max, step);
    gtk_scale_set_draw_value(GTK_SCALE(scale), FALSE);
    gtk_widget_set_size_request(scale, 260, -1);
    GtkWidget *ends = gtk_center_box_new();
    GtkWidget *a = gtk_label_new(lo), *b = gtk_label_new(hi);
    gtk_widget_add_css_class(a, "tahoe-scale-end");
    gtk_widget_add_css_class(b, "tahoe-scale-end");
    gtk_center_box_set_start_widget(GTK_CENTER_BOX(ends), a);
    gtk_center_box_set_end_widget(GTK_CENTER_BOX(ends), b);
    gtk_box_append(GTK_BOX(col), scale);
    gtk_box_append(GTK_BOX(col), ends);
    adw_action_row_add_suffix(ADW_ACTION_ROW(row), col);
    *row_out = row;
    return scale;
}

static void tahoe_switch_inverted(AdwPreferencesGroup *g, const char *title, GSettings *s, const char *key) {
    if (!s) return;
    GtkWidget *row = adw_switch_row_new();
    adw_preferences_row_set_title(ADW_PREFERENCES_ROW(row), title);
    g_settings_bind(s, key, row, "active", G_SETTINGS_BIND_INVERT_BOOLEAN);
    adw_preferences_group_add(g, row);
}

typedef struct { GSettings *s; const char *key; const char *const *values; guint n; gboolean busy; } TahoeCombo;

static void tahoe_combo_from_settings(GSettings *s, const char *key, gpointer data) {
    AdwComboRow *row = ADW_COMBO_ROW(data);
    TahoeCombo *c = g_object_get_data(G_OBJECT(row), "tahoe");
    char *v = g_settings_get_string(s, key);
    guint sel = GTK_INVALID_LIST_POSITION;
    for (guint i = 0; i < c->n; i++) if (g_strcmp0(v, c->values[i]) == 0) sel = i;
    g_free(v);
    c->busy = TRUE;
    adw_combo_row_set_selected(row, sel);
    c->busy = FALSE;
}
static void tahoe_combo_changed(GObject *o, GParamSpec *ps G_GNUC_UNUSED, gpointer d G_GNUC_UNUSED) {
    TahoeCombo *c = g_object_get_data(o, "tahoe");
    guint i = adw_combo_row_get_selected(ADW_COMBO_ROW(o));
    if (!c->busy && i < c->n) g_settings_set_string(c->s, c->key, c->values[i]);
}
static void tahoe_combo(AdwPreferencesGroup *g, const char *title, GSettings *s, const char *key,
                        const char *const *values, const char *const *names) {
    if (!s) return;
    GtkWidget *row = adw_combo_row_new();
    adw_preferences_row_set_title(ADW_PREFERENCES_ROW(row), title);
    GtkStringList *l = gtk_string_list_new(names);
    TahoeCombo *c = g_new0(TahoeCombo, 1);
    c->s = s; c->key = key; c->values = values; c->n = g_strv_length((char **)values);
    c->busy = TRUE;
    g_object_set_data_full(G_OBJECT(row), "tahoe", c, g_free);
    adw_combo_row_set_model(ADW_COMBO_ROW(row), G_LIST_MODEL(l));
    g_object_unref(l);
    g_signal_connect(row, "notify::selected", G_CALLBACK(tahoe_combo_changed), NULL);
    char *sig = g_strconcat("changed::", key, NULL);
    g_signal_connect_object(s, sig, G_CALLBACK(tahoe_combo_from_settings), row, 0);
    g_free(sig);
    tahoe_combo_from_settings(s, key, row);
    adw_preferences_group_add(g, row);
}

static void tahoe_set_dock_size(int size) {
    GSettings *s = tahoe_dock();
    size = CLAMP(size, 24, 96);
    if (s && g_settings_get_int(s, "dash-max-icon-size") != size) g_settings_set_int(s, "dash-max-icon-size", size);
}
static void tahoe_size_changed(GtkRange *r, gpointer d G_GNUC_UNUSED) {
    int v = (int)round(gtk_range_get_value(r));
    tahoe_set_dock_size(v);
    if (state.dock_icon_size == v) return;
    state.dock_icon_size = v;
    schedule_json_save();
}
static void tahoe_size_from_settings(GSettings *s, const char *key, gpointer scale) {
    int v = g_settings_get_int(s, key);
    if ((int)round(gtk_range_get_value(GTK_RANGE(scale))) != v) gtk_range_set_value(GTK_RANGE(scale), v);
}

/* A key of the effect itself: switching the extension off makes the shell
 * reload every other extension, which can hang it. */
static GSettings *tahoe_lamp(void) { return tahoe_settings("org.gnome.shell.extensions.com.github.hermes83.compiz-alike-magic-lamp-effect"); }
static gboolean tahoe_genie_on(void) {
    GSettings *s = tahoe_lamp();
    return s && g_settings_get_boolean(s, "genie");
}
static void tahoe_genie_changed(GObject *o, GParamSpec *ps G_GNUC_UNUSED, gpointer d G_GNUC_UNUSED) {
    GSettings *s = tahoe_lamp();
    gboolean want = adw_combo_row_get_selected(ADW_COMBO_ROW(o)) == 0;
    if (s && want != g_settings_get_boolean(s, "genie")) g_settings_set_boolean(s, "genie", want);
}

static void tahoe_autohide_changed(GObject *o, GParamSpec *ps G_GNUC_UNUSED, gpointer d G_GNUC_UNUSED) {
    GSettings *s = tahoe_dock();
    gboolean hide = adw_switch_row_get_active(ADW_SWITCH_ROW(o));
    if (g_settings_get_boolean(s, "dock-fixed") == !hide) return;
    g_settings_set_boolean(s, "intellihide", FALSE);
    g_settings_set_boolean(s, "autohide", hide);
    g_settings_set_boolean(s, "dock-fixed", !hide);
}

/* Stage Manager is an extension of its own. It goes to the end of the list:
 * the shell reloads every extension listed after one that is switched off. */
static gboolean tahoe_stage_on(GSettings *shell) {
    char **on = g_settings_get_strv(shell, "enabled-extensions");
    char **off = g_settings_get_strv(shell, "disabled-extensions");
    gboolean r = g_strv_contains((const char *const *)on, TAHOE_STAGE) && !g_strv_contains((const char *const *)off, TAHOE_STAGE);
    g_strfreev(on);
    g_strfreev(off);
    return r;
}
static void tahoe_strv_set(GSettings *s, const char *key, const char *item, gboolean want) {
    char **old = g_settings_get_strv(s, key);
    if (g_strv_contains((const char *const *)old, item) != want) {
        GStrvBuilder *b = g_strv_builder_new();
        for (char **p = old; *p; p++) if (!g_str_equal(*p, item)) g_strv_builder_add(b, *p);
        if (want) g_strv_builder_add(b, item);
        char **now = g_strv_builder_end(b);
        g_settings_set_strv(s, key, (const char *const *)now);
        g_strfreev(now);
        g_strv_builder_unref(b);
    }
    g_strfreev(old);
}
static void tahoe_stage_changed(GObject *o, GParamSpec *ps G_GNUC_UNUSED, gpointer shell) {
    gboolean want = adw_switch_row_get_active(ADW_SWITCH_ROW(o));
    if (want == tahoe_stage_on(shell)) return;
    tahoe_strv_set(shell, "disabled-extensions", TAHOE_STAGE, FALSE);
    tahoe_strv_set(shell, "enabled-extensions", TAHOE_STAGE, want);
}
static void tahoe_stage_from_settings(GSettings *shell, const char *key G_GNUC_UNUSED, gpointer row) {
    gboolean on = tahoe_stage_on(shell);
    if (adw_switch_row_get_active(ADW_SWITCH_ROW(row)) != on) adw_switch_row_set_active(ADW_SWITCH_ROW(row), on);
}

static void tahoe_browser_changed(GObject *o, GParamSpec *ps G_GNUC_UNUSED, gpointer d G_GNUC_UNUSED) {
    GPtrArray *apps = g_object_get_data(o, "tahoe-apps");
    guint i = adw_combo_row_get_selected(ADW_COMBO_ROW(o));
    if (i >= apps->len) return;
    static const char *const types[] = { "x-scheme-handler/http", "x-scheme-handler/https", "text/html" };
    for (guint t = 0; t < G_N_ELEMENTS(types); t++) {
        GError *e = NULL;
        if (!g_app_info_set_as_default_for_type(g_ptr_array_index(apps, i), types[t], &e)) {
            g_warning("default browser: %s", e->message);
            g_clear_error(&e);
        }
    }
}
static void tahoe_browser_row(AdwPreferencesGroup *g) {
    GPtrArray *apps = g_ptr_array_new_with_free_func(g_object_unref);
    GtkStringList *names = gtk_string_list_new(NULL);
    GAppInfo *cur = g_app_info_get_default_for_type("x-scheme-handler/https", FALSE);
    guint sel = GTK_INVALID_LIST_POSITION;
    GList *all = g_app_info_get_recommended_for_type("x-scheme-handler/https");
    for (GList *l = all; l; l = l->next) {
        GAppInfo *a = l->data;
        if (!g_app_info_should_show(a)) continue;
        if (cur && g_app_info_equal(a, cur)) sel = apps->len;
        g_ptr_array_add(apps, g_object_ref(a));
        gtk_string_list_append(names, g_app_info_get_display_name(a));
    }
    g_list_free_full(all, g_object_unref);
    g_clear_object(&cur);
    GtkWidget *row = adw_combo_row_new();
    adw_preferences_row_set_title(ADW_PREFERENCES_ROW(row), T_("Веб-браузер по умолчанию", "Default web browser"));
    adw_combo_row_set_model(ADW_COMBO_ROW(row), G_LIST_MODEL(names));
    g_object_unref(names);
    adw_combo_row_set_selected(ADW_COMBO_ROW(row), sel);
    g_object_set_data_full(G_OBJECT(row), "tahoe-apps", apps, (GDestroyNotify)g_ptr_array_unref);
    g_signal_connect(row, "notify::selected", G_CALLBACK(tahoe_browser_changed), NULL);
    adw_preferences_group_add(g, row);
}

static GtkWidget *get_tahoe_dock_page(void) {
    static GtkWidget *nav = NULL;
    if (nav) return nav;
    load_config(); /* otherwise saving writes factory glass values */
    GSettings *s = tahoe_dock();
    GSettings *wm = tahoe_settings("org.gnome.desktop.wm.preferences");
    GSettings *mt = tahoe_settings("org.gnome.mutter");
    AdwPreferencesPage *page = ADW_PREFERENCES_PAGE(adw_preferences_page_new());
    gtk_widget_add_css_class(GTK_WIDGET(page), "tahoe-dock-page");

    AdwPreferencesGroup *g = tahoe_group(page, "Dock");
    GtkWidget *row;
    if (s) {
        GtkWidget *sc = tahoe_scale(T_("Размер", "Size"), T_("Маленький", "Small"), T_("Большой", "Large"), 24, 96, 1, &row);
        gtk_range_set_value(GTK_RANGE(sc), g_settings_get_int(s, "dash-max-icon-size"));
        g_signal_connect(sc, "value-changed", G_CALLBACK(tahoe_size_changed), NULL);
        g_signal_connect_object(s, "changed::dash-max-icon-size", G_CALLBACK(tahoe_size_from_settings), sc, 0);
        adw_preferences_group_add(g, row);
        sc = tahoe_scale(T_("Увеличение", "Magnification"), T_("Выкл.", "Off"), T_("Большое", "Large"), 1.0, 3.0, 0.05, &row);
        g_settings_bind(s, "magnify-max-scale", gtk_range_get_adjustment(GTK_RANGE(sc)), "value", G_SETTINGS_BIND_DEFAULT);
        adw_preferences_group_add(g, row);
        static const char *const pos[] = { "LEFT", "BOTTOM", "RIGHT", NULL };
        const char *posn[] = { T_("Слева", "Left"), T_("Снизу", "Bottom"), T_("Справа", "Right"), NULL };
        tahoe_combo(g, T_("Размещение на экране", "Position on screen"), s, "dock-position", pos, posn);
    }
    row = adw_combo_row_new();
    adw_preferences_row_set_title(ADW_PREFERENCES_ROW(row), T_("Убирать окна в Dock с эффектом", "Minimize windows using"));
    const char *eff[] = { T_("Джинн", "Genie Effect"), T_("Простое уменьшение", "Scale Effect"), NULL };
    GtkStringList *l = gtk_string_list_new(eff);
    adw_combo_row_set_model(ADW_COMBO_ROW(row), G_LIST_MODEL(l));
    g_object_unref(l);
    adw_combo_row_set_selected(ADW_COMBO_ROW(row), tahoe_genie_on() ? 0 : 1);
    g_signal_connect(row, "notify::selected", G_CALLBACK(tahoe_genie_changed), NULL);
    adw_preferences_group_add(g, row);

    g = tahoe_group(page, NULL);
    static const char *const dbl[] = { "toggle-maximize", "minimize", "none", NULL };
    const char *dbln[] = { T_("Заполнить", "Fill"), T_("Убрать в Dock", "Minimize"), T_("Ничего не делать", "Do Nothing"), NULL };
    tahoe_combo(g, T_("Двойной клик на строке заголовка окна", "Double-click a window’s title bar to"), wm, "action-double-click-titlebar", dbl, dbln);
    tahoe_switch_inverted(g, T_("Убирать окна в Dock в значок приложения", "Minimize windows into application icon"),
        tahoe_settings("org.gnome.shell.extensions.kiwi"), "minimize-to-dock");
    if (s) {
        static const char *const clk[] = { "minimize", "focus-or-previews", NULL };
        const char *clkn[] = { T_("Убирать окно в Dock", "Minimize window"), T_("Показывать окна", "Show windows"), NULL };
        tahoe_combo(g, T_("Клик на значке открытого приложения", "Click the icon of an open app to"), s, "click-action", clk, clkn);
        row = adw_switch_row_new();
        adw_preferences_row_set_title(ADW_PREFERENCES_ROW(row), T_("Автоматически скрывать или показывать Dock", "Automatically hide and show the Dock"));
        adw_switch_row_set_active(ADW_SWITCH_ROW(row), !g_settings_get_boolean(s, "dock-fixed"));
        g_signal_connect(row, "notify::active", G_CALLBACK(tahoe_autohide_changed), NULL);
        adw_preferences_group_add(g, row);
        tahoe_switch(g, T_("Анимировать открывающиеся приложения", "Animate opening applications"), s, "animate-launch");
        tahoe_switch(g, T_("Показывать индикаторы открытых приложений", "Show indicators for open applications"), s, "show-running-indicators");
        tahoe_switch(g, T_("Показывать недавние приложения в Dock", "Show recent apps in Dock"), s, "show-recent-apps");
        tahoe_switch(g, T_("Показывать открытые приложения в Dock", "Show open apps in the Dock"), s, "show-running");
        tahoe_switch(g, T_("Анимировать значки, требующие внимания", "Animate icons that need attention"), s, "dance-urgent-applications");
        tahoe_switch(g, T_("Показывать Корзину", "Show Trash"), s, "show-trash");
        tahoe_switch(g, T_("Показывать Dock на всех мониторах", "Show the Dock on every display"), s, "multi-monitor");
    }

    GSettings *shell = tahoe_settings("org.gnome.shell"), *stage = tahoe_settings("org.gnome.shell.extensions.stage-manager");
    if (shell && stage) {
        g = tahoe_group(page, "Stage Manager");
        row = adw_switch_row_new();
        adw_preferences_row_set_title(ADW_PREFERENCES_ROW(row), "Stage Manager");
        adw_switch_row_set_active(ADW_SWITCH_ROW(row), tahoe_stage_on(shell));
        g_signal_connect(row, "notify::active", G_CALLBACK(tahoe_stage_changed), shell);
        g_signal_connect_object(shell, "changed::enabled-extensions", G_CALLBACK(tahoe_stage_from_settings), row, 0);
        adw_preferences_group_add(g, row);
        tahoe_switch_inverted(g, T_("Показывать недавние приложения в Stage Manager", "Show recent apps in Stage Manager"), stage, "sidebar-auto-hide");
    }

    g = tahoe_group(page, NULL);
    tahoe_browser_row(g);

    g = tahoe_group(page, T_("Окна", "Windows"));
    tahoe_switch(g, T_("Перетягивать окна к краям экрана для размещения плиткой", "Drag windows to screen edges to tile"), mt, "edge-tiling");
    tahoe_switch(g, T_("Открывать новые окна в центре экрана", "Open new windows in the centre"), mt, "center-new-windows");

    g = tahoe_group(page, "Mission Control");
    tahoe_switch(g, T_("Создавать рабочие столы автоматически", "Add Spaces automatically"), mt, "dynamic-workspaces");
    tahoe_switch(g, T_("Рабочие столы только на основном мониторе", "Spaces on the main display only"), mt, "workspaces-only-on-primary");

    GSettings *hc = tahoe_settings("org.gnome.shell.extensions.macw1y-hot-corners");
    if (hc) {
        static const char *const act[] = { "none", "mission-control", "desktop", "notification-center", "apps", "lock", NULL };
        const char *actn[] = { "–", "Mission Control", T_("Рабочий стол", "Desktop"), T_("Центр уведомлений", "Notification Center"),
            T_("Приложения", "Apps"), T_("Заблокировать экран", "Lock Screen"), NULL };
        g = tahoe_group(page, T_("Активные углы", "Hot Corners"));
        tahoe_combo(g, T_("Верхний левый", "Top left"), hc, "top-left", act, actn);
        tahoe_combo(g, T_("Верхний правый", "Top right"), hc, "top-right", act, actn);
        tahoe_combo(g, T_("Нижний левый", "Bottom left"), hc, "bottom-left", act, actn);
        tahoe_combo(g, T_("Нижний правый", "Bottom right"), hc, "bottom-right", act, actn);
    }

    GtkWidget *tv = adw_toolbar_view_new();
    GtkWidget *hb = adw_header_bar_new();
    gtk_widget_add_css_class(hb, "flat");
    adw_toolbar_view_add_top_bar(ADW_TOOLBAR_VIEW(tv), hb);
    adw_toolbar_view_set_content(ADW_TOOLBAR_VIEW(tv), GTK_WIDGET(page));
    nav = GTK_WIDGET(adw_navigation_page_new(tv, T_("Рабочий стол и Dock", "Desktop & Dock")));
    adw_navigation_page_set_tag(ADW_NAVIGATION_PAGE(nav), "dock");
    g_object_ref_sink(nav);
    return nav;
}

static void tahoe_open_dock(AdwNavigationSplitView *sv, GtkListBox *box, GtkListBoxRow *row) {
    GtkWidget *page = get_tahoe_dock_page();
    adw_navigation_split_view_set_content(sv, ADW_NAVIGATION_PAGE(page));
    adw_navigation_split_view_set_show_content(sv, TRUE);
    if (box && row) gtk_list_box_select_row(box, row);
    update_window_active_panel_id(sv, "dock");
    schedule_update_panel_headerbar(sv);
}

static gboolean tahoe_open_dock_later(gpointer data) {
    AdwNavigationSplitView *sv = ADW_NAVIGATION_SPLIT_VIEW(data);
    if (g_object_get_data(G_OBJECT(sv), "mac_user_navigated")) return G_SOURCE_REMOVE;
    tahoe_open_dock(sv, g_object_get_data(G_OBJECT(sv), "mac_main_listbox"), g_object_get_data(G_OBJECT(sv), "mac_dock_row"));
    return G_SOURCE_REMOVE;
}

static void tahoe_add_dock_row(AdwNavigationSplitView *sv, GtkListBox *list) {
    if (g_object_get_data(G_OBJECT(sv), "mac_dock_row")) return;
    GtkListBoxRow *row = GTK_LIST_BOX_ROW(gtk_list_box_row_new());
    g_object_set_data(G_OBJECT(row), "is_dock_row", GINT_TO_POINTER(1));
    GtkWidget *grid = gtk_grid_new();
    gtk_widget_set_hexpand(grid, TRUE);
    gtk_grid_set_column_spacing(GTK_GRID(grid), 6);
    gtk_grid_attach(GTK_GRID(grid), gtk_image_new_from_icon_name("view-app-grid-symbolic"), 0, 0, 1, 1);
    GtkWidget *label = gtk_label_new("");
    gtk_widget_set_hexpand(label, TRUE);
    gtk_grid_attach(GTK_GRID(grid), label, 1, 0, 1, 1);
    gtk_list_box_row_set_child(row, grid);
    MacPanelRowData *d = g_new0(MacPanelRowData, 1);
    d->row = row;
    d->id = g_strdup("dock");
    g_object_set_data_full(G_OBJECT(row), "data", d, (GDestroyNotify)g_free);
    gtk_list_box_append(list, GTK_WIDGET(row));
    g_object_set_data(G_OBJECT(sv), "mac_dock_row", row);
}
