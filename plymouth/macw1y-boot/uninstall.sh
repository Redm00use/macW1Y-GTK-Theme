#!/bin/bash
set -e

# ==============================================================================
# macW1Y Boot Theme Uninstaller / Restore Ubuntu Default
# ==============================================================================

if [ "$(id -u)" -ne 0 ]; then
    echo "❌ This script requires superuser (root) rights."
    echo "Please run it with sudo:"
    echo "   sudo bash $0"
    exit 1
fi

THEME_NAME="macw1y-boot"
THEME_DIR="/usr/share/plymouth/themes/${THEME_NAME}"
GRUB_CONFIG="/etc/default/grub"

echo "=================================================="
echo " 🔄 Restoring the default Ubuntu boot splash "
echo "=================================================="

# 1. Повернення стандартної теми bgrt
if [ -f "/usr/share/plymouth/themes/bgrt/bgrt.plymouth" ]; then
    echo "⚙️ Setting the default BGRT theme..."
    update-alternatives --set default.plymouth /usr/share/plymouth/themes/bgrt/bgrt.plymouth
elif [ -f "/usr/share/plymouth/themes/spinner/spinner.plymouth" ]; then
    echo "⚙️ Setting the Spinner theme..."
    update-alternatives --set default.plymouth /usr/share/plymouth/themes/spinner/spinner.plymouth
fi

# Видалення теми зі списку альтернатив
update-alternatives --remove default.plymouth "${THEME_DIR}/${THEME_NAME}.plymouth" 2>/dev/null || true

# 2. Відновлення GRUB
if [ -f "${GRUB_CONFIG}.bak_mactheme" ]; then
    echo "🔧 Restoring the /etc/default/grub backup..."
    cp "${GRUB_CONFIG}.bak_mactheme" "${GRUB_CONFIG}"
    update-grub
else
    # Видаляємо додані параметри
    sed -i 's/ bgrt.disable=1//g' "${GRUB_CONFIG}"
    sed -i 's/ vt.global_cursor_default=0//g' "${GRUB_CONFIG}"
    update-grub
fi

# 3. Оновлення initramfs
echo "📦 Updating initramfs..."
update-initramfs -u

echo "=================================================="
echo "✅ The default Ubuntu boot look has been restored."
echo "=================================================="
