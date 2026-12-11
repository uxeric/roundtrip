// Guess what kind of device something is from the clues we have, and keep the
// reasons so the UI can explain the guess instead of asserting it.

const SERVICE_HINTS = [
  [/^_(ipp|ipps|printer|pdl-datastream|uscan|uscans|scanner)\._tcp$/, 'printer', 'advertises printing over mDNS'],
  [/^_hue\._tcp$/, 'hub', 'is a Philips Hue bridge'],
  [/^_(hap|homekit)\._tcp$/, 'iot', 'speaks HomeKit'],
  [/^_googlecast\._tcp$/, 'media', 'is a Chromecast target'],
  [/^_(airplay|raop)\._tcp$/, 'media', 'accepts AirPlay'],
  [/^_spotify-connect\._tcp$/, 'speaker', 'is a Spotify Connect speaker'],
  [/^_sonos\._tcp$/, 'speaker', 'is a Sonos speaker'],
  [/^_(companion-link|apple-mobdev2)\._tcp$/, 'apple', 'is an Apple device'],
  [/^_(smb|afpovertcp|nfs)\._tcp$/, 'computer', 'shares files'],
  [/^_(ssh|sftp-ssh)\._tcp$/, 'computer', 'runs SSH'],
  [/^_workstation\._tcp$/, 'computer', 'announces itself as a workstation'],
  [/^_(rfb|vnc)\._tcp$/, 'computer', 'offers screen sharing'],
  [/^_(matter|matterc)\._(tcp|udp)$/, 'iot', 'is a Matter device'],
  [/^_(esphomelib|esphome)\._tcp$/, 'iot', 'runs ESPHome'],
  [/^_(home-assistant)\._tcp$/, 'server', 'runs Home Assistant'],
  [/^_(plexmediasvr|plex)\._tcp$/, 'server', 'runs Plex'],
  [/^_(amzn-wplay|amzn-alexa)\._tcp$/, 'speaker', 'is an Amazon device'],
];

const PORT_HINTS = [
  [[631, 9100, 515], 'printer', 'has printer ports open'],
  [[62078], 'phone', 'has the iPhone sync port open'],
  [[8008, 8009], 'media', 'has Chromecast ports open'],
  [[1400], 'speaker', 'has the Sonos port open'],
  [[554, 8554], 'camera', 'streams RTSP video'],
  [[5000, 5001], 'nas', 'has Synology DSM ports open'],
  [[32400], 'server', 'runs Plex'],
  [[8123], 'server', 'runs Home Assistant'],
  [[1883, 8883], 'server', 'runs an MQTT broker'],
  [[445, 139], 'computer', 'shares files over SMB'],
  [[3389], 'computer', 'accepts Remote Desktop'],
  [[22], 'computer', 'runs SSH'],
  [[53], 'router', 'answers DNS'],
];

const VENDOR_HINTS = [
  [/apple/i, 'apple', 'Apple'],
  [/philips lighting|signify/i, 'hub', 'Philips Hue'],
  [/sonos/i, 'speaker', 'Sonos'],
  [/roku/i, 'media', 'Roku'],
  [/espressif|tuya|shelly|lifi labs|wiz/i, 'iot', 'a smart-home chip maker'],
  [/raspberry/i, 'server', 'Raspberry Pi'],
  [/synology|qnap|western digital/i, 'nas', 'a NAS maker'],
  [/hewlett|hp inc|canon|epson|brother|lexmark|xerox/i, 'printer', 'a printer maker'],
  [/nintendo|sony interactive|microsoft.*xbox/i, 'console', 'a game console maker'],
  [/amazon/i, 'speaker', 'Amazon'],
  [/google/i, 'media', 'Google'],
  [/samsung|lg electronics|vizio|tcl|hisense|gaoshengda/i, 'media', 'a TV and streaming-box maker'],
  [/ring|arlo|wyze|hikvision|dahua|reolink/i, 'camera', 'a camera maker'],
  [/tp-link|netgear|ubiquiti|eero|asus|linksys|mikrotik|cisco|aruba/i, 'network', 'a networking-gear maker'],
  [/intel|realtek|liteon|azurewave|dell|lenovo|micro-star|gigabyte|asrock/i, 'computer', 'a PC component maker'],
];

const OS_HINTS = {
  iOS: 'phone', android: 'phone', macOS: 'computer', windows: 'computer',
  linux: 'computer', freebsd: 'server', tvOS: 'media',
};

export function classify({ isGateway, isSelf, mdnsTypes = [], ports = [], vendor, randomMac, hostnames = [], tsOS }) {
  const why = [];
  if (isSelf) return { type: 'self', why: ['this is the machine running the map'] };
  if (isGateway) return { type: 'router', why: ['is the default gateway'] };

  for (const [re, type, reason] of SERVICE_HINTS) {
    if (mdnsTypes.some((t) => re.test(t))) {
      why.push(reason);
      if (type !== 'apple' && type !== 'computer') return { type, why };
      if (type === 'computer') return { type, why };
    }
  }

  const open = new Set(ports.map((p) => p.port));
  for (const [list, type, reason] of PORT_HINTS) {
    if (list.some((p) => open.has(p))) {
      why.push(reason);
      return { type, why };
    }
  }

  if (tsOS && OS_HINTS[tsOS]) {
    why.push(`reports ${tsOS} to Tailscale`);
    return { type: OS_HINTS[tsOS], why };
  }

  const name = hostnames.join(' ').toLowerCase();
  if (/iphone|android|pixel|galaxy|phone/.test(name)) return { type: 'phone', why: ['hostname looks like a phone'] };
  if (/ipad|tablet/.test(name)) return { type: 'tablet', why: ['hostname looks like a tablet'] };
  if (/tv|roku|chromecast|firestick|shield/.test(name)) return { type: 'media', why: ['hostname looks like a TV device'] };
  if (/macbook|laptop|desktop|-pc\b|imac/.test(name)) return { type: 'computer', why: ['hostname looks like a computer'] };

  if (vendor) {
    for (const [re, type, label] of VENDOR_HINTS) {
      if (re.test(vendor)) {
        why.push(`made by ${label}`);
        if (type === 'apple') return { type: randomMac ? 'phone' : 'computer', why: [...why, randomMac ? 'uses a private MAC address' : 'uses a fixed MAC address'] };
        return { type, why };
      }
    }
  }

  if (randomMac) return { type: 'phone', why: ['uses a private MAC address, which phones do by default'] };
  return { type: 'unknown', why: why.length ? why : ['no identifying clues yet'] };
}
