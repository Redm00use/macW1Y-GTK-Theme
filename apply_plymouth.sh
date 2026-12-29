#!/bin/bash
set -e

# ==============================================================================
# macW1Y Boot Splash (Plymouth) & Kernel Initramfs Setup for macW1Y Theme
# ==============================================================================

if [ "$(id -u)" -ne 0 ]; then
    echo "❌ Installation requires superuser (root) rights."
    echo "Run the script with sudo:"
    echo "   sudo bash $0"
    exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
THEME_NAME="macw1y-boot"
THEME_SRC="$SCRIPT_DIR/plymouth/macw1y-boot"
THEME_DST="/usr/share/plymouth/themes/$THEME_NAME"

echo "=================================================="
echo " 🍎 Activating the macW1Y Plymouth boot splash     "
echo "=================================================="

# 1. Копіювання файлів теми
echo "📁 Copying theme files to $THEME_DST..."
mkdir -p "$THEME_DST"
cp -r "$THEME_SRC/"* "$THEME_DST/"
chmod 644 "$THEME_DST"/*
chmod 755 "$THEME_DST"

# 2. Реєстрація теми у Plymouth Alternatives та вибір за замовчуванням
echo "⚙️ Configuring default.plymouth in update-alternatives..."
update-alternatives --install /usr/share/plymouth/themes/default.plymouth default.plymouth "$THEME_DST/$THEME_NAME.plymouth" 200
update-alternatives --set default.plymouth "$THEME_DST/$THEME_NAME.plymouth"

# 3. Налаштування конфігурації демона /etc/plymouth/plymouthd.conf
echo "📝 Writing /etc/plymouth/plymouthd.conf..."
mkdir -p /etc/plymouth
cat << 'EOF' > /etc/plymouth/plymouthd.conf
[Daemon]
Theme=macw1y-boot
ShowDelay=0
DeviceTimeout=8
EOF

# 4. Налаштування параметрів ядра GRUB (вимкнення логотипу вендора BGRT)
GRUB_DEFAULT="/etc/default/grub"
if [ -f "$GRUB_DEFAULT" ]; then
    echo "🔧 Checking kernel parameters in $GRUB_DEFAULT..."
    if ! grep -q "bgrt.disable=1" "$GRUB_DEFAULT"; then
        sed -i 's/GRUB_CMDLINE_LINUX_DEFAULT="\([^"]*\)"/GRUB_CMDLINE_LINUX_DEFAULT="\1 bgrt.disable=1 vt.global_cursor_default=0"/' "$GRUB_DEFAULT"
        sed -i 's/  */ /g' "$GRUB_DEFAULT"
    fi
    echo "🔄 Updating the GRUB configuration (update-grub)..."
    update-grub
fi

# 5. Встановлення правил sudoers для mac-налаштувань
rm -f /etc/sudoers.d/99-mactheme /etc/sudoers.d/99_mactheme 2>/dev/null || true
if [ -d "$SCRIPT_DIR/etc/sudoers.d" ]; then
    echo "🔐 Updating security rules in /etc/sudoers.d/..."
    for sf in "$SCRIPT_DIR/etc/sudoers.d/"*; do
        if [ -f "$sf" ]; then
            sbase="$(basename "$sf")"
            [ "$sbase" = "99-mactheme" ] && continue
            cp -f "$sf" "/etc/sudoers.d/$sbase"
            chown root:root "/etc/sudoers.d/$sbase"
            chmod 440 "/etc/sudoers.d/$sbase"
        fi
    done
fi

# 6. Оновлення образу ядра initramfs (щоб завантажувач увімкнувся з перших мілісекунд)
echo "📦 Rebuilding the initramfs boot image (takes 15-25 seconds)..."
update-initramfs -u -k all

echo "=================================================="
echo "✅ The macW1Y Plymouth theme is active!"
echo "   - White logo centered on a pure black background"
echo "   - Smooth progress indicator during boot"
echo "   - Progress indicator during shutdown and reboot"
echo "   - The old Ubuntu visuals (bgrt/spinner) are fully replaced"
echo "=================================================="
