export function Name() { return "Montech LUMI Hub"; }
export function VendorId() { return 0x0416; }
export function ProductId() { return 0x7374; }
export function Publisher() { return "SignalRGB Community"; }
export function Size() { return [3, 3]; }
export function DefaultPosition() { return [120, 80]; }
export function DefaultScale() { return 8.0; }
export function Type() { return "Hid"; }
export function DeviceType() { return "lightingcontroller"; }
export function Validate(endpoint) {
	return endpoint.interface === 2 && endpoint.usage === 0x0091 && endpoint.usage_page === 0xFF1B;
}
export function ImageUrl() { return "https://assets.signalrgb.com/devices/default/misc/usb-drive-render.png"; }
export function ConflictingProcesses() { return ["LUMI.exe"]; }
/* global
shutdownColor:readonly
LightingMode:readonly
forcedColor:readonly
hwBrightness:readonly
port3Leds:readonly
port4Leds:readonly
*/
export function ControllableParameters() {
	return [
		{property: "shutdownColor", group: "lighting", label: "Shutdown Color", description: "This color is applied to the device when the System or SignalRGB is shutting down", min: "0", max: "360", type: "color", default: "#000000"},
		{property: "LightingMode", group: "lighting", label: "Lighting Mode", description: "Determines where the device's RGB comes from. Canvas pulls from the active Effect, while Forced overrides it to a specific color", type: "combobox", values: ["Canvas", "Forced"], default: "Canvas"},
		{property: "forcedColor", group: "lighting", label: "Forced Color", description: "The color used when 'Forced' Lighting Mode is enabled", min: "0", max: "360", type: "color", default: "#009bde"},
		{property: "hwBrightness", group: "lighting", label: "Hardware Brightness", description: "Hardware brightness level on the Montech LUMI Hub (1-4)", step: "1", type: "number", min: "1", max: "4", default: "4"},
		{property: "port3Leds", group: "lighting", label: "Port 3 ARGB LED Count", description: "Number of LEDs on ARGB Port 3 (0 to disable sending to Port 3)", step: "1", type: "number", min: "0", max: "120", default: "30"},
		{property: "port4Leds", group: "lighting", label: "Port 4 ARGB LED Count", description: "Number of LEDs on ARGB Port 4 (0 to disable sending to Port 4)", step: "1", type: "number", min: "0", max: "120", default: "30"},
	];
}

const vLedNames = ["All Fans"];
const vLedPositions = [[1, 1]];

export function LedNames() {
	return vLedNames;
}
export function LedPositions() {
	return vLedPositions;
}

/*
 * Montech LUMI Hub (VID 0x0416, PID 0x7374, Interface 2, Usage Page 0xFF1B, Usage 0x0091)
 * 64-byte HID reports with Report ID 0x01:
 *   [0x01, opcode, 0x00, 0x00, 0x00, payloadLength, ...payload]
 *
 * Opcodes:
 *   0xD0 - Poll fan status & RPMs (returns up to 16 3-byte slots at offset 6: [flags|(port<<4)|fan, rpmHi, rpmLo])
 *   0xD2 - Single-fan lighting (Ports 1-2): payload len 0x14
 *   0xD3 - ARGB strip lighting (Ports 3-4): payload len 0x14 + 3-byte LED count suffix
 *   0xD4 - Global lighting switch / MB ARGB sync: [0x00, allOff] or [0x01]
 *   0xD5 - Firmware info query: [0x00, 0x00, 0x01] -> "WM64,02,HS,MT,LUMI HUB,V1.00.27"
 *   0xDC - Bind fan list to group: [groupId, count, ...(flags|(port<<4)|fan)]
 *   0xDF - Group lighting: payload len 0x14
 */

const REPORT_ID = 0x01;
const PACKET_LENGTH = 64;
const MODE_STATIC = 0x05;
const DEFAULT_SPEED = 0x03;
const POLL_INTERVAL_MS = 3000;
const RESEND_INTERVAL_MS = 1000;

let connectedFans = [
	[0, 0], [0, 1], [0, 2], [0, 3], [0, 4],
	[1, 0], [1, 1], [1, 2], [1, 3], [1, 4],
];
let lastSentKey = "";
let lastSendTime = 0;
let lastPollTime = 0;

export function Initialize() {
	device.setName(Name());
	device.setSize(Size());
	device.setControllableLeds(vLedNames, vLedPositions);

	readFirmwareInfo();

	// Ensure All Lighting Off and MB ARGB Sync are disabled so software RGB applies cleanly,
	// and clear any group binding so individual/unified fan packets take effect.
	sendCommand(0xD4, [0x00, 0x00]);
	device.pause(5);
	sendCommand(0xDC, [0x00, 0x00]);
	device.pause(5);

	pollConnectedFans(true);

	lastSentKey = "";
	lastSendTime = 0;
}

export function Render() {
	const now = Date.now();

	if (now - lastPollTime >= POLL_INTERVAL_MS) {
		pollConnectedFans(false);
		lastPollTime = now;
	}

	sendUnifiedColors();
}

export function Shutdown(SystemSuspending) {
	const color = SystemSuspending ? "#000000" : shutdownColor;

	sendUnifiedColors(color, true);
}

function readFirmwareInfo() {
	device.clearReadBuffer();
	sendCommand(0xD5, [0x00, 0x00, 0x01], 2);

	const resp = device.read([REPORT_ID], PACKET_LENGTH, 50);

	if (resp && resp.length > 9 && resp[1] === 0xD5) {
		const raw = resp.slice(9);
		const zeroIdx = raw.indexOf(0);
		const text = String.fromCharCode(...(zeroIdx >= 0 ? raw.slice(0, zeroIdx) : raw));

		device.log(`Montech LUMI Hub firmware: ${text}`);
	}
}

function pollConnectedFans(forceLog) {
	device.clearReadBuffer();
	sendCommand(0xD0, [0x00], 1);

	const resp = device.read([REPORT_ID], PACKET_LENGTH, 30);

	if (!resp || resp.length < 54 || resp[1] !== 0xD0) {
		return;
	}

	const discovered = [];

	for (let i = 0; i < 16; i++) {
		const offset = 6 + i * 3;
		const info = resp[offset];

		if ((info & 0x80) === 0) {
			continue;
		}

		const port = (info >> 4) & 0x03;
		const fan = info & 0x0F;

		if (port === 0 || port === 1) {
			discovered.push([port, fan]);
		}
	}

	if (discovered.length > 0) {
		const changed = discovered.length !== connectedFans.length ||
			discovered.some((pair, idx) => pair[0] !== connectedFans[idx][0] || pair[1] !== connectedFans[idx][1]);

		connectedFans = discovered;

		if (changed || forceLog) {
			device.log(`Detected ${connectedFans.length} connected Montech fan(s)`);
			lastSentKey = "";
		}
	}
}

function sendUnifiedColors(overrideColor, forceSend = false) {
	const [r, g, b] = resolveColor(overrideColor);
	const isBlack = r === 0 && g === 0 && b === 0;
	const openFlag = isBlack ? 0x01 : 0x00;
	const brightness = Math.min(4, Math.max(1, Number(hwBrightness) || 4));
	const p3Count = Math.min(120, Math.max(0, Number(port3Leds) || 0));
	const p4Count = Math.min(120, Math.max(0, Number(port4Leds) || 0));

	const stateKey = `${r},${g},${b},${brightness},${p3Count},${p4Count}`;
	const now = Date.now();

	if (!forceSend && stateKey === lastSentKey && (now - lastSendTime) < RESEND_INTERVAL_MS) {
		return;
	}

	lastSentKey = stateKey;
	lastSendTime = now;

	for (let i = 0; i < connectedFans.length; i++) {
		const [port, fan] = connectedFans[i];

		sendFanColor(port, fan, r, g, b, brightness, openFlag);
	}

	if (p3Count > 0) {
		sendLightBarColor(2, p3Count, r, g, b, brightness, openFlag);
	}

	if (p4Count > 0) {
		sendLightBarColor(3, p4Count, r, g, b, brightness, openFlag);
	}

	device.clearReadBuffer();
}

function sendFanColor(port, fan, r, g, b, brightness, openFlag) {
	const payload = [
		(port << 4) & 0xFF,
		((port << 4) | (fan & 0x0F)) & 0xFF,
		MODE_STATIC,
		brightness,
		DEFAULT_SPEED,
		r, g, b,
		r, g, b,
		r, g, b,
		r, g, b,
		0x01,
		openFlag,
		0x04,
	];

	sendCommand(0xD2, payload, 0x14);
}

function sendLightBarColor(port, ledCount, r, g, b, brightness, openFlag) {
	const payload = [
		(port << 4) & 0xFF,
		0x00,
		MODE_STATIC,
		brightness,
		DEFAULT_SPEED,
		r, g, b,
		r, g, b,
		r, g, b,
		r, g, b,
		0x01,
		openFlag,
		0x04,
		(ledCount >> 8) & 0xFF,
		ledCount & 0xFF,
		0x00,
	];

	sendCommand(0xD3, payload, 0x14);
}

function sendCommand(opcode, payload, lengthField) {
	const len = lengthField !== undefined ? lengthField : payload.length;
	const packet = [REPORT_ID, opcode, 0x00, 0x00, 0x00, len, ...payload];

	device.write(packet, PACKET_LENGTH);
}

function resolveColor(overrideColor) {
	if (overrideColor) {
		return hexToRgb(overrideColor);
	}

	if (LightingMode === "Forced") {
		return hexToRgb(forcedColor);
	}

	return device.color(1, 1);
}

function hexToRgb(hex) {
	const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);

	if (!result) {
		return [0, 0, 0];
	}

	return [
		parseInt(result[1], 16),
		parseInt(result[2], 16),
		parseInt(result[3], 16),
	];
}
