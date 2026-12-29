#!/bin/bash
set -e

# ==============================================================================
# macW1Y Boot Theme Installer for Ubuntu 24.04
# Deep Customization (Root/Kernel Boot Splash)
# ==============================================================================

if [ "$(id -u)" -ne 0 ]; then
    echo "❌ This script requires superuser (root) rights."
    echo "Please run it with sudo:"
    echo "   sudo bash $0"
    exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
THEME_NAME="macw1y-boot"
THEME_DIR="/usr/share/plymouth/themes/${THEME_NAME}"

echo "=================================================="
echo " Installing macW1Y Boot Splash "
echo "=================================================="

# 1. Створення каталогу теми
echo "📁 Copying theme files to ${THEME_DIR}..."
mkdir -p "${THEME_DIR}"
cp -r "${SCRIPT_DIR}/"* "${THEME_DIR}/"
chmod 644 "${THEME_DIR}"/*
chmod 755 "${THEME_DIR}"

# 2. Реєстрація теми у Plymouth Alternatives
echo "⚙️ Registering the theme with Plymouth..."
update-alternatives --install /usr/share/plymouth/themes/default.plymouth default.plymouth "${THEME_DIR}/${THEME_NAME}.plymouth" 200
update-alternatives --set default.plymouth "${THEME_DIR}/${THEME_NAME}.plymouth"

# 3. Налаштування GRUB для відключення логотипу материнської плати (BGRT)
GRUB_CONFIG="/etc/default/grub"
if [ -f "${GRUB_CONFIG}" ]; then
    echo "🔧 Setting GRUB kernel parameters (hiding the laptop/motherboard logo)..."
    
    # Резервна копія
    if [ ! -f "${GRUB_CONFIG}.bak_mactheme" ]; then
        cp "${GRUB_CONFIG}" "${GRUB_CONFIG}.bak_mactheme"
        echo "   GRUB backup created: ${GRUB_CONFIG}.bak_mactheme"
    fi

    # Додаємо bgrt.disable=1 та vt.global_cursor_default=0 якщо їх немає
    if ! grep -q "bgrt.disable=1" "${GRUB_CONFIG}"; then
        sed -i 's/GRUB_CMDLINE_LINUX_DEFAULT="\([^"]*\)"/GRUB_CMDLINE_LINUX_DEFAULT="\1 bgrt.disable=1 vt.global_cursor_default=0"/' "${GRUB_CONFIG}"
        # Очищуємо зайві подвійні пробіли
        sed -i 's/  */ /g' "${GRUB_CONFIG}"
        echo "   Kernel parameters added: bgrt.disable=1 vt.global_cursor_default=0"
    else
        echo "   bgrt.disable parameters are already present in GRUB."
    fi

    # Оновлення конфігурації GRUB
    echo "🔄 Updating GRUB (update-grub)..."
    update-grub
fi

# 4. Оновлення initramfs
echo "📦 Updating the kernel boot image (update-initramfs -u)..."
echo "   This may take 20-30 seconds..."
update-initramfs -u

echo "=================================================="
echo "✅ The macW1Y boot theme is installed!"
echo "   - macW1Y logo centered on a pure black background"
echo "   - macW1Y boot progress bar"
echo "   - Laptop vendor logo and Ubuntu text are disabled"
echo "=================================================="
