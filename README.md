# Montech LUMI Hub — SignalRGB Plugin

Custom [SignalRGB](https://signalrgb.com/) plugin for the **Montech LUMI Hub** fan & ARGB controller (`VID: 0x0416`, `PID: 0x7374`) with **direct per-LED 24-bit RGB control**.

## Features

- **Direct Per-LED Fan Control (`0xE2`):** Streams individual 24-bit `(R, G, B)` colors directly to all **26 outer ring LEDs** on every connected Montech fan across Ports 1 & 2 (with the hub firmware automatically mirroring adjacent ring angles to the 6 inner hub LEDs across all 32 physical WS2812 LEDs per fan).
- **Automatic Per-Fan Subdevices:** Polls the LUMI Hub (`0xD0`) to automatically discover connected daisy-chained fans (up to 10 per port) and spawns an independent rotatable/positionable SignalRGB subdevice (`Port 1 Fan 1`, `Port 1 Fan 2`, …) on the **Layouts** canvas for each fan.
- **Independent Port 3 & Port 4 ARGB Subdevices:** Exposes `Port 3 ARGB` and `Port 4 ARGB` as independent SignalRGB subdevices (`0xD3`, up to 320 LEDs each, defaulting to `120` LEDs so full-length Montech case ARGB strips light completely out of the box; set LED count to `0` to hide unused ports).
- **Per-Chunk State Deduplication:** Tracks each 13-LED fan chunk and strip state so unchanged frames are not re-sent unnecessarily, while active canvas animations stream smoothly at 50+ FPS over USB High-Speed HID.
- **Clean Handover & Shutdown:** Automatically disables *All Lighting Off* / *MB ARGB Sync* overrides (`0xD4`), clears group bindings (`0xDC`), registers Montech LUMI (`LUMI.exe`, `LUMI HUB.exe`, etc.) in SignalRGB's Conflict Mitigator (`ConflictingProcesses` with `AllowConflictBypass = false`) so SignalRGB automatically closes it when **Automatically Close Conflicting Programs** is enabled, and cleanly exits `0xE2` override mode back to hardware static `Shutdown Color` when SignalRGB closes or the system sleeps.

---

## Deploying to SignalRGB

### Prerequisites
1. **SignalRGB** installed on Windows.
2. **Close the Montech LUMI app (`LUMI.exe`)** completely (exit it from the Windows system tray if running, and disable its auto-start if you want SignalRGB to manage lighting on boot).

### Option 1: Quick Install via PowerShell (Recommended)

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
2. Fully **quit and relaunch SignalRGB** so it reloads the user `Plugins` directory.
3. Open SignalRGB → **Layouts** to position, scale, and rotate each discovered `Port X Fan Y` subdevice (and `Port 3 ARGB` / `Port 4 ARGB` if used).

---

## Hardware & Protocol Notes

- **USB Identifiers:** `VID 0x0416`, `PID 0x7374` (USB 2.0 High-Speed HID)
- **HID Endpoint:** Interface `2`, Usage Page `0xFF1B`, Usage `0x0091`, Report ID `0x01`, 64-byte output/input reports
- **Packet Framing:** `[0x01, opcode, subcmd, 0x00, 0x00, payloadLength, ...payload]` (zero-padded to 64 bytes)

| Opcode | Description |
| ------ | ----------- |
| `0xD0` | Poll fan connection bitmap & 16-bit big-endian RPMs (16 × 3-byte slots starting at byte 6) |
| `0xD2` | Hardware preset lighting control for Ports 1 & 2 (`payloadLength = 0x14`, mode `0x05` = Static) |
| `0xD3` | 3-pin ARGB header lighting control for Ports 3 & 4 (`payloadLength = 0x14`, 16-bit BE LED count up to 320; firmware supports preset/static modes only on Ports 3 & 4) |
| `0xD4` | Global lighting power / Motherboard ARGB sync toggle |
| `0xD5` | Firmware version query (e.g. `WM64,02,HS,MT,LUMI HUB,V1.00.27`) |
| `0xD9` | Fan PWM duty cycle control (`[(port << 4) \| fan, dutyPercent]`) |
| `0xDC` | Group fan binding list |
| `0xDF` | Group lighting control |
| `0xE2` | **Direct per-LED 24-bit RGB control** (`pkt[2] = 0x01`): `[0x01, 0xE2, 0x01, 0, 0, 0x02, enable, (port<<4)\|fan]` toggles per-LED override; `[0x01, 0xE2, 0x01, 0, 0, 0x2A, 0x02, (port<<4)\|fan, chunk(0\|1), ...39 RGB bytes]` writes 13 RGB LEDs per chunk (Chunk 0 = physical LEDs `6..18` reversed along Side A; Chunk 1 = physical LEDs `19..31` forward along Side B; physical LEDs `0..5` on the inner hub mirror `11..13` and `24..26`) |
