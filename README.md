# Montech LUMI Hub — SignalRGB Plugin

Custom [SignalRGB](https://signalrgb.com/) plugin for the **Montech LUMI Hub** fan & ARGB controller (`VID: 0x0416`, `PID: 0x7374`).

## Features

- **Automatic Fan Discovery:** Polls the LUMI Hub (`0xD0`) to automatically detect connected fans across Ports 1 and 2.
- **Unified SignalRGB Canvas Sync:** Samples color from the SignalRGB canvas (or a Forced Color override) and applies it across all connected Montech fans (`0xD2`) and ARGB strips on Ports 3 & 4 (`0xD3`).
- **State Deduplication:** Caches the last sent RGB/brightness configuration so redundant HID packets are not spammed on static frames.
- **Clean Handover:** Automatically disables *All Lighting Off* / *MB ARGB Sync* overrides (`0xD4`), clears group bindings (`0xDC`), and declares `LUMI.exe` as a conflicting process so SignalRGB can manage exclusive access.

---

## Deploying to SignalRGB

### Prerequisites
1. **SignalRGB** installed on Windows.
2. **Close the Montech LUMI app (`LUMI.exe`)** completely (exit it from the Windows system tray if running, and disable its auto-start if you want SignalRGB to manage lighting on boot). Both apps communicate over the same HID interface and should not run simultaneously.

### Option 1: Quick Install via PowerShell (Recommended)

Clone this repository and run the included `install.ps1` script:

```powershell
git clone https://github.com/bradzab0623/montech-lumi-signalrgb.git
cd montech-lumi-signalrgb
.\install.ps1
```

Then **restart SignalRGB** (right-click the SignalRGB tray icon → **Quit**, then relaunch SignalRGB).

### Option 2: Manual Deployment

1. Copy [`Montech_LUMI_Hub.js`](./Montech_LUMI_Hub.js) into your SignalRGB user plugins folder:
   ```text
   %USERPROFILE%\Documents\WhirlwindFX\Plugins\
   ```
   *(Typically `C:\Users\<YourUsername>\Documents\WhirlwindFX\Plugins\Montech_LUMI_Hub.js` — create the `Plugins` folder if it does not exist.)*
2. Fully **quit and relaunch SignalRGB** so it scans the user `Plugins` directory.
3. Open SignalRGB → **Devices** and verify **Montech LUMI Hub** appears.
4. *(Optional)* Position the **Montech LUMI Hub** on your **Layouts** canvas to choose where it samples colors from, or open its device settings to adjust:
   - **Lighting Mode:** `Canvas` (default) or `Forced`
   - **Hardware Brightness:** `1` – `4` (default `4`)
   - **Port 3 / Port 4 ARGB LED Count:** Number of LEDs on ARGB headers 3 & 4 (`0` disables sending to that port)
   - **Shutdown Color:** Color applied when SignalRGB exits or the PC sleeps/shuts down

---

## Updating the Plugin

After pulling changes or editing `Montech_LUMI_Hub.js` in this repo:

1. Re-run `.\install.ps1` (or copy `Montech_LUMI_Hub.js` to `%USERPROFILE%\Documents\WhirlwindFX\Plugins\`).
2. Restart SignalRGB to reload the updated plugin.

---

## Hardware & Protocol Notes

- **USB Identifiers:** `VID 0x0416` (Nuvoton), `PID 0x7374`
- **HID Endpoint:** Interface `2`, Usage Page `0xFF1B`, Usage `0x0091`, Report ID `0x01`, 64-byte output/input reports
- **Packet Framing:** `[0x01, opcode, 0x00, 0x00, 0x00, payloadLength, ...payload]` (zero-padded to 64 bytes)

| Opcode | Description |
| ------ | ----------- |
| `0xD0` | Poll fan connection bitmap & 16-bit big-endian RPMs (16 × 3-byte slots starting at byte 6) |
| `0xD2` | Fan lighting control for Ports 1 & 2 (`payloadLength = 0x14`, mode `0x05` = Static) |
| `0xD3` | ARGB strip lighting control for Ports 3 & 4 (`payloadLength = 0x14`, includes 16-bit LED count) |
| `0xD4` | Global lighting power / Motherboard ARGB sync toggle |
| `0xD5` | Firmware version query (e.g. `WM64,02,HS,MT,LUMI HUB,V1.00.27`) |
| `0xD9` | Fan PWM duty cycle control (`[(port << 4) \| fan, dutyPercent]`) |
| `0xDC` | Group fan binding list |
| `0xDF` | Group lighting control |
