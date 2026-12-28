#!/bin/zsh
set -eu
cd "${0:A:h}"
node build.mjs
dest="拾页.app/Contents"
mkdir -p "$dest/MacOS" "$dest/Resources" bin
cat > "$dest/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>拾页</string>
<key>CFBundleDisplayName</key><string>拾页</string>
<key>CFBundleIdentifier</key><string>local.daybook.reader</string>
<key>CFBundleExecutable</key><string>Daybook</string>
<key>CFBundleIconFile</key><string>Daybook.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/><key>NSAllowsArbitraryLoadsInWebContent</key><true/></dict>
</dict></plist>
PLIST
cp Desktop.swift bin/main.swift
swiftc -module-cache-path "$PWD/bin/module-cache" bin/main.swift WechatCapture.swift WechatTitles.swift -o "$dest/MacOS/Daybook"
swift -module-cache-path "$PWD/bin/module-cache" MacIcon.swift "$dest/Resources/Daybook.icns"
sed 's/^export function/function/' src/page-text.mjs > "$dest/Resources/page-text.js"
echo 'return pageText(document,command,ticket,values)' >> "$dest/Resources/page-text.js"
codesign --force --sign - "拾页.app"
