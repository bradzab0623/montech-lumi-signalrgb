export function Name() { return "Montech LUMI Hub"; }
export function VendorId() { return 0x0416; }
export function ProductId() { return 0x7374; }
export function Publisher() { return "SignalRGB Community"; }
export function Size() { return [1, 1]; }
export function DefaultPosition() { return [120, 80]; }
export function DefaultScale() { return 7.0; }
export function Type() { return "Hid"; }
export function DeviceType() { return "lightingcontroller"; }
export function SubdeviceController() { return true; }
export function Validate(endpoint) {
	return endpoint.interface === 2 && endpoint.usage === 0x0091 && endpoint.usage_page === 0xFF1B;
}
export function ImageUrl() { return "https://assets.signalrgb.com/devices/default/misc/usb-drive-render.png"; }
export function ConflictingProcesses() {
	return ["LUMI.exe", "Lumi.exe", "lumi.exe", "LUMI HUB.exe", "LumiHub.exe", "Montech LUMI.exe"];
}
export function AllowConflictBypass() { return false; }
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
		{property: "LightingMode", group: "lighting", label: "Lighting Mode", description: "Determines where the device's RGB comes from. Canvas pulls each individual LED from the active Effect, while Forced overrides all LEDs to a single color", type: "combobox", values: ["Canvas", "Forced"], default: "Canvas"},
		{property: "forcedColor", group: "lighting", label: "Forced Color", description: "The color used when 'Forced' Lighting Mode is enabled", min: "0", max: "360", type: "color", default: "#009bde"},
		{property: "port3Leds", group: "lighting", label: "Port 3 ARGB LED Count", description: "Number of LEDs on 3-pin ARGB Port 3 (0 to disable Port 3 subdevice)", step: "1", type: "number", min: "0", max: "320", default: "120"},
		{property: "port4Leds", group: "lighting", label: "Port 4 ARGB LED Count", description: "Number of LEDs on 3-pin ARGB Port 4 (0 to disable Port 4 subdevice)", step: "1", type: "number", min: "0", max: "320", default: "120"},
		{property: "hwBrightness", group: "lighting", label: "Port 3/4 Hardware Brightness", description: "Hardware brightness level for 3-pin ARGB Ports 3 & 4 (1-4)", step: "1", type: "number", min: "1", max: "4", default: "4"},
	];
}

export function LedNames() {
	return [];
}
export function LedPositions() {
	return [];
}

/*
 * Montech LUMI Hub (VID 0x0416, PID 0x7374, Interface 2, Usage Page 0xFF1B, Usage 0x0091)
 * 64-byte HID reports with Report ID 0x01:
 *   [0x01, opcode, subcmd, 0x00, 0x00, payloadLength, ...payload]
 *
 * Opcodes:
 *   0xD0 - Poll fan connection bitmap & 16-bit BE RPMs (16 x 3-byte slots at offset 6: [flags|(port<<4)|fan, rpmHi, rpmLo])
 *   0xD2 - Single-fan hardware mode lighting (Ports 1-2): payload len 0x14
 *   0xD3 - 3-pin ARGB header lighting (Ports 3-4): payload len 0x14 + [ledCountHi, ledCountLo, 0x00] (max 320 LEDs)
 *   0xD4 - Global lighting switch / MB ARGB sync: [0x00, allOff] or [0x01]
 *   0xD5 - Firmware info query: [0x00, 0x00, 0x01] -> "WM64,02,HS,MT,LUMI HUB,V1.00.27"
 *   0xDC - Bind fan list to group: [groupId, count, ...]
 *   0xE2 - Direct per-LED 24-bit RGB control for fans on Ports 1 & 2 (pkt[2] = 0x01):
 *          Enable/disable override: [0x01, 0xE2, 0x01, 0x00, 0x00, 0x02, enable(1|0), (port<<4)|fan]
 *          Write LED RGB chunk:     [0x01, 0xE2, 0x01, 0x00, 0x00, 0x2A, 0x02, (port<<4)|fan, chunk(0|1), ...39 RGB bytes]
 *          - Chunk 0: 13 outer ring LEDs (physical indices 6..18, Side A arc; indices 11..13 also mirror to 3 hub LEDs)
 *          - Chunk 1: 13 outer ring LEDs (physical indices 19..31, Side B arc; indices 24..26 also mirror to 3 hub LEDs)
 */

const REPORT_ID = 0x01;
const PACKET_LENGTH = 64;
const MODE_STATIC = 0x05;
const STATIC_SPEED = 0x03;
const POLL_INTERVAL_MS = 3000;
const RESEND_INTERVAL_MS = 1000;

const FAN_IMAGE_URL = "https://assets.signalrgb.com/devices/default/fans/fan.png";
const STRIP_IMAGE_URL = "https://assets.signalrgb.com/devices/default/misc/light-strip.png";
const FAN_SIZE = [11, 11];
const FAN_LED_POSITIONS = [
	// Side A arc (top-left -> 9 o'clock -> bottom-left): maps to Chunk 0 reversed (LED[18] down to LED[6])
	[4, 0], [3, 0], [2, 1], [1, 2], [0, 3], [0, 4], [0, 5], [0, 6], [0, 7], [1, 8], [2, 9], [3, 10], [4, 10],
	// Side B arc (bottom-right -> 3 o'clock -> top-right): maps to Chunk 1 forward (LED[19] up to LED[31])
	[6, 10], [7, 10], [8, 9], [9, 8], [10, 7], [10, 6], [10, 5], [10, 4], [10, 3], [9, 2], [8, 1], [7, 0], [6, 0],
];
const FAN_LED_NAMES = Array.from({ length: FAN_LED_POSITIONS.length }, (_, i) => `LED ${i + 1}`);

let connectedFans = [];
const activeFanIds = new Set();
const activeStripIds = new Set();
const directEnabledFans = new Set();
const chunkCache = new Map();
let stripCache = { p3Key: "", p3Time: 0, p4Key: "", p4Time: 0 };
let lastPollTime = 0;

export function Initialize() {
	device.setName(Name());

	activeFanIds.clear();
	activeStripIds.clear();
	directEnabledFans.clear();
	chunkCache.clear();
	stripCache = { p3Key: "", p3Time: 0, p4Key: "", p4Time: 0 };

	readFirmwareInfo();

	// Disable All-Lighting-Off and MB ARGB Sync, and clear group bindings.
	sendCommand(0xD4, [0x00, 0x00]);
	device.pause(5);
	sendCommand(0xDC, [0x00, 0x00]);
	device.pause(5);

	let found = false;

	for (let attempt = 0; attempt < 3 && !found; attempt++) {
		found = pollConnectedFans(true);

		if (!found) {
			device.pause(15);
		}
	}

	if (!found && connectedFans.length === 0) {
		connectedFans = [
			[0, 0], [0, 1], [0, 2], [0, 3], [0, 4],
			[1, 0], [1, 1], [1, 2], [1, 3], [1, 4],
		];
		syncFanSubdevices();
	}

	syncStripSubdevices();
	lastPollTime = Date.now();
}

export function onport3LedsChanged() {
	syncStripSubdevices();
	stripCache.p3Key = "";
}

export function onport4LedsChanged() {
	syncStripSubdevices();
	stripCache.p4Key = "";
}

export function Render() {
	const now = Date.now();

	if (now - lastPollTime >= POLL_INTERVAL_MS) {
		pollConnectedFans(false);
		lastPollTime = now;
	}

	renderFans(null, false, now);
	renderStrips(null, false, now);
}

export function Shutdown(SystemSuspending) {
	const color = SystemSuspending ? "#000000" : shutdownColor;
	const rgb = hexToRgb(color);
	const brightness = clampBrightness();

	// Hand fans cleanly back from 0xE2 per-LED override to hardware static shutdown color.
	for (let i = 0; i < connectedFans.length; i++) {
		const [port, fan] = connectedFans[i];

		setFanDirectMode(port, fan, false);
		sendFanStaticColor(port, fan, rgb, brightness);
	}

	directEnabledFans.clear();
	chunkCache.clear();

	renderStrips(color, true, Date.now());
	device.clearReadBuffer();
}

function fanSubdeviceId(port, fan) {
	return `P${port + 1}_Fan${fan + 1}`;
}

function fanKey(port, fan) {
	return `${port}:${fan}`;
}

function syncFanSubdevices() {
	const desiredIds = new Set();

	for (let i = 0; i < connectedFans.length; i++) {
		const [port, fan] = connectedFans[i];
		const id = fanSubdeviceId(port, fan);
		const key = fanKey(port, fan);

		desiredIds.add(id);

		if (!activeFanIds.has(id)) {
			device.createSubdevice(id);
			device.setSubdeviceName(id, `Port ${port + 1} Fan ${fan + 1}`);
			device.setSubdeviceImageUrl(id, FAN_IMAGE_URL);
			device.setSubdeviceSize(id, FAN_SIZE[0], FAN_SIZE[1]);
			device.setSubdeviceLeds(id, FAN_LED_NAMES, FAN_LED_POSITIONS);
			activeFanIds.add(id);
		}

		if (!directEnabledFans.has(key)) {
			setFanDirectMode(port, fan, true);
			directEnabledFans.add(key);
			chunkCache.delete(`${key}:0`);
			chunkCache.delete(`${key}:1`);
		}
	}

	for (const existingId of Array.from(activeFanIds)) {
		if (!desiredIds.has(existingId)) {
			device.removeSubdevice(existingId);
			activeFanIds.delete(existingId);
		}
	}
}

function syncStripSubdevices() {
	const p3Count = clampStripLeds(port3Leds);
	const p4Count = clampStripLeds(port4Leds);

	updateStripSubdevice("P3_ARGB", "Port 3 ARGB", p3Count > 0);
	updateStripSubdevice("P4_ARGB", "Port 4 ARGB", p4Count > 0);
}

function updateStripSubdevice(id, label, enabled) {
	if (enabled && !activeStripIds.has(id)) {
		device.createSubdevice(id);
		device.setSubdeviceName(id, label);
		device.setSubdeviceImageUrl(id, STRIP_IMAGE_URL);
		device.setSubdeviceSize(id, 3, 3);
		device.setSubdeviceLeds(id, [label], [[1, 1]]);
		activeStripIds.add(id);
	} else if (!enabled && activeStripIds.has(id)) {
		device.removeSubdevice(id);
		activeStripIds.delete(id);
	}
}

function readFirmwareInfo() {
	device.clearReadBuffer();
	sendCommand(0xD5, [0x00, 0x00, 0x01], 2);

	const resp = readMatchingOpcode(0xD5, 50);

	if (resp && resp.length > 9) {
		const raw = resp.slice(9);
		const zeroIdx = raw.indexOf(0);
		const text = String.fromCharCode(...(zeroIdx >= 0 ? raw.slice(0, zeroIdx) : raw));

		device.log(`Montech LUMI Hub firmware: ${text}`);
	}
}

function pollConnectedFans(forceLog) {
	device.clearReadBuffer();
	sendCommand(0xD0, [0x00], 1);

	const resp = readMatchingOpcode(0xD0, 25);

	if (!resp || resp.length < 54) {
		return false;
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

		if ((port === 0 || port === 1) && fan <= 9) {
			discovered.push([port, fan]);
		}
	}

	if (discovered.length === 0) {
		return false;
	}

	const changed = discovered.length !== connectedFans.length ||
		discovered.some((pair, idx) => pair[0] !== connectedFans[idx][0] || pair[1] !== connectedFans[idx][1]);

	connectedFans = discovered;

	if (changed || forceLog) {
		device.log(`Detected ${connectedFans.length} connected Montech fan(s) (26 addressable LEDs/fan)`);
		syncFanSubdevices();
	}

	return true;
}

function readMatchingOpcode(expectedOpcode, timeoutMs) {
	for (let tries = 0; tries < 6; tries++) {
		const resp = device.read([REPORT_ID], PACKET_LENGTH, timeoutMs);

		if (!resp || resp.length === 0) {
			return null;
		}

		if (resp[1] === expectedOpcode) {
			return resp;
		}
	}

	return null;
}

function renderFans(overrideColor, forceSend, now) {
	const forced = !overrideColor && LightingMode === "Forced";
	const fixedRgb = overrideColor ? hexToRgb(overrideColor) : (forced ? hexToRgb(forcedColor) : null);
	let wroteAny = false;

	for (let i = 0; i < connectedFans.length; i++) {
		const [port, fan] = connectedFans[i];
		const id = fanSubdeviceId(port, fan);
		const key = fanKey(port, fan);

		if (!directEnabledFans.has(key)) {
			setFanDirectMode(port, fan, true);
			directEnabledFans.add(key);
			wroteAny = true;
		}

		const chunk0 = new Array(39);
		const chunk1 = new Array(39);

		for (let k = 0; k < 26; k++) {
			let r, g, b;

			if (fixedRgb) {
				r = fixedRgb[0];
				g = fixedRgb[1];
				b = fixedRgb[2];
			} else {
				const pos = FAN_LED_POSITIONS[k];
				const col = device.subdeviceColor(id, pos[0], pos[1]);

				if (col && col.length >= 3) {
					r = col[0];
					g = col[1];
					b = col[2];
				} else {
					r = 0;
					g = 0;
					b = 0;
				}
			}

			if (k < 13) {
				const dst = (12 - k) * 3;

				chunk0[dst] = r;
				chunk0[dst + 1] = g;
				chunk0[dst + 2] = b;
			} else {
				const dst = (k - 13) * 3;

				chunk1[dst] = r;
				chunk1[dst + 1] = g;
				chunk1[dst + 2] = b;
			}
		}

		if (sendChunkIfNeeded(port, fan, 0, chunk0, `${key}:0`, forceSend, now)) {
			wroteAny = true;
		}

		if (sendChunkIfNeeded(port, fan, 1, chunk1, `${key}:1`, forceSend, now)) {
			wroteAny = true;
		}
	}

	if (wroteAny) {
		device.clearReadBuffer();
	}
}

function sendChunkIfNeeded(port, fan, chunkIdx, rgbBytes, cacheKey, forceSend, now) {
	const sig = rgbBytes.join(",");
	const prev = chunkCache.get(cacheKey);

	if (!forceSend && prev && prev.sig === sig && (now - prev.time) < RESEND_INTERVAL_MS) {
		return false;
	}

	chunkCache.set(cacheKey, { sig, time: now });
	sendFanDirectChunk(port, fan, chunkIdx, rgbBytes);

	return true;
}

function renderStrips(overrideColor, forceSend, now) {
	const brightness = clampBrightness();
	const forced = !overrideColor && LightingMode === "Forced";
	const p3Count = clampStripLeds(port3Leds);
	const p4Count = clampStripLeds(port4Leds);
	let wroteAny = false;

	if (p3Count > 0) {
		const rgb = resolveStripColor("P3_ARGB", overrideColor, forced);
		const key = `${rgb[0]},${rgb[1]},${rgb[2]},${brightness},${p3Count}`;

		if (forceSend || key !== stripCache.p3Key || (now - stripCache.p3Time) >= RESEND_INTERVAL_MS) {
			stripCache.p3Key = key;
			stripCache.p3Time = now;
			sendLightBarColor(2, p3Count, rgb, brightness);
			wroteAny = true;
		}
	}

	if (p4Count > 0) {
		const rgb = resolveStripColor("P4_ARGB", overrideColor, forced);
		const key = `${rgb[0]},${rgb[1]},${rgb[2]},${brightness},${p4Count}`;

		if (forceSend || key !== stripCache.p4Key || (now - stripCache.p4Time) >= RESEND_INTERVAL_MS) {
			stripCache.p4Key = key;
			stripCache.p4Time = now;
			sendLightBarColor(3, p4Count, rgb, brightness);
			wroteAny = true;
		}
	}

	if (wroteAny) {
		device.clearReadBuffer();
	}
}

function resolveStripColor(subdeviceId, overrideColor, forced) {
	if (overrideColor) {
		return hexToRgb(overrideColor);
	}

	if (forced) {
		return hexToRgb(forcedColor);
	}

	const col = device.subdeviceColor(subdeviceId, 1, 1);

	if (col && col.length >= 3) {
		return [col[0], col[1], col[2]];
	}

	return [0, 0, 0];
}

function setFanDirectMode(port, fan, enable) {
	const pf = (((port & 0x01) << 4) | (fan & 0x0F)) & 0xFF;
	const packet = [REPORT_ID, 0xE2, 0x01, 0x00, 0x00, 0x02, enable ? 0x01 : 0x00, pf];

	device.write(packet, PACKET_LENGTH);
}

function sendFanDirectChunk(port, fan, chunkIdx, rgbBytes) {
	const pf = (((port & 0x01) << 4) | (fan & 0x0F)) & 0xFF;
	const packet = [REPORT_ID, 0xE2, 0x01, 0x00, 0x00, 0x2A, 0x02, pf, chunkIdx & 0xFF, ...rgbBytes];

	device.write(packet, PACKET_LENGTH);
}

function sendFanStaticColor(port, fan, rgb, brightness) {
	const [r, g, b] = rgb;
	const openFlag = (r === 0 && g === 0 && b === 0) ? 0x01 : 0x00;
	const payload = [
		(port << 4) & 0xFF,
		((port << 4) | (fan & 0x0F)) & 0xFF,
		MODE_STATIC,
		brightness,
		STATIC_SPEED,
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

function sendLightBarColor(port, ledCount, rgb, brightness) {
	const [r, g, b] = rgb;
	const openFlag = (r === 0 && g === 0 && b === 0) ? 0x01 : 0x00;
	const payload = [
		(port << 4) & 0xFF,
		0x00,
		MODE_STATIC,
		brightness,
		STATIC_SPEED,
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

function clampBrightness() {
	return Math.min(4, Math.max(1, Number(hwBrightness) || 4));
}

function clampStripLeds(value) {
	return Math.min(320, Math.max(0, Number(value) || 0));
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
