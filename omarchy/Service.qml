import QtQuick
import Quickshell
import Quickshell.Io

// One client for every monitor. The Roundtrip server is the user unit
// eric-roundtrip.service, not a child of the shell, so a shell restart never
// interrupts a scan. This only reads /api/summary and sends the odd action.
Item {
  id: root

  readonly property int port: 29417
  readonly property string baseUrl: "http://127.0.0.1:" + port
  readonly property string unit: "eric-roundtrip.service"

  // "connecting" until the first answer, then "online" or "offline".
  property string phase: "connecting"
  property var summary: null
  property real seenAt: 0
  property bool seenLoaded: false
  property int failDelay: 2000
  property string stdoutText: ""
  property string pendingAction: ""

  readonly property var arrivals: newer(summary ? summary.arrivals : [], "at")
  readonly property var newExposed: newer(summary ? summary.exposed : [], "since")
  readonly property bool alert: phase === "online" && (arrivals.length > 0 || newExposed.length > 0)

  function newer(list, field) {
    var out = []
    if (!seenLoaded || !list) return out
    for (var i = 0; i < list.length; i++) {
      var t = Date.parse(list[i][field] || "")
      if (isFinite(t) && t > seenAt) out.push(list[i])
    }
    return out
  }

  function refresh() {
    if (fetcher.running) return
    root.stdoutText = ""
    fetcher.command = ["curl", "-s", "-m", "4", "-w", "\n__HTTP_%{http_code}__", baseUrl + "/api/summary"]
    fetcher.running = true
  }

  function settle() {
    var raw = String(stdoutText || "")
    var status = 0
    var marker = raw.lastIndexOf("\n__HTTP_")
    var body = raw
    if (marker >= 0) {
      body = raw.slice(0, marker)
      var match = raw.slice(marker).match(/__HTTP_(\d{3})__/)
      if (match) status = parseInt(match[1], 10)
    }
    var payload = null
    try { payload = JSON.parse(body) } catch (e) { payload = null }
    if (status === 200 && payload && payload.devices) {
      summary = payload
      phase = "online"
      failDelay = 2000
      poll.interval = 10000
    } else {
      phase = phase === "connecting" && failDelay < 8000 ? "connecting" : "offline"
      failDelay = Math.min(30000, failDelay * 2)
      poll.interval = failDelay
    }
  }

  // Everything that is on the map now counts as seen.
  function markSeen() {
    if (phase !== "online") return
    seenAt = Date.now()
    seenFile.setText(JSON.stringify({ seenAt: new Date(seenAt).toISOString() }) + "\n")
  }

  function rescan() {
    runAction(["curl", "-s", "-m", "4", "-X", "POST", baseUrl + "/api/rescan"])
  }

  function startServer() {
    phase = "connecting"
    failDelay = 2000
    runAction(["systemctl", "--user", "restart", unit])
  }

  function openPage(path) {
    Quickshell.execDetached(["omarchy-launch-webapp", baseUrl + path])
  }

  function runAction(cmd) {
    if (actor.running) return
    actor.command = cmd
    actor.running = true
  }

  Timer {
    id: poll
    interval: 10000
    repeat: true
    running: true
    triggeredOnStart: true
    onTriggered: root.refresh()
  }

  // Written only by this service, so it is not watched.
  FileView {
    id: seenFile
    path: Quickshell.env("HOME") + "/.local/state/roundtrip/plugin.json"
    atomicWrites: true
    printErrors: false
    onLoaded: {
      try {
        var t = Date.parse(JSON.parse(text()).seenAt || "")
        root.seenAt = isFinite(t) ? t : Date.now()
      } catch (e) {
        root.seenAt = Date.now()
      }
      root.seenLoaded = true
    }
    onLoadFailed: {
      // First run: start from now rather than flagging every known device.
      root.seenAt = Date.now()
      root.seenLoaded = true
      Quickshell.execDetached(["mkdir", "-p", Quickshell.env("HOME") + "/.local/state/roundtrip"])
      Qt.callLater(function() {
        seenFile.setText(JSON.stringify({ seenAt: new Date(root.seenAt).toISOString() }) + "\n")
      })
    }
  }

  Process {
    id: fetcher
    stdout: StdioCollector {
      id: out
      // curl's -w line arrives even when the connection is refused, so the
      // stream always finishes with a status to settle on.
      onStreamFinished: {
        root.stdoutText = out.text
        root.settle()
      }
    }
  }

  Process {
    id: actor
    onExited: {
      poll.interval = 1500
      poll.restart()
    }
  }

  Component.onCompleted: console.log("roundtrip: service starting")
}
