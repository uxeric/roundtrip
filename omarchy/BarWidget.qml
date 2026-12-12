import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui

// A radar glyph in the bar. It turns urgent when a device joins or a risky
// service opens since the card was last opened. Left click opens the card,
// right click opens Netrun straight away.
BarWidget {
  id: root
  moduleName: "eric.roundtrip"

  property var rt: null
  property bool popupOpen: false

  readonly property bool online: !!rt && rt.phase === "online"
  readonly property var sum: online ? rt.summary : null
  readonly property color fg: Commons.Color.popups.text
  readonly property color dim: Qt.darker(fg, 1.45)
  readonly property int exposedShown: 4

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  function lookupService() {
    var shell = bar && bar.shell ? bar.shell : null
    if (!shell || typeof shell.serviceFor !== "function") return
    var found = shell.serviceFor(moduleName)
    if (found) rt = found
  }

  function open() {
    popupOpen = true
    if (rt) rt.markSeen()
  }
  function close() { popupOpen = false }
  function toggle() { if (popupOpen) close(); else open() }

  function launch(path) {
    close()
    if (rt) rt.openPage(path)
  }

  Timer {
    interval: 250
    repeat: true
    running: !root.rt
    triggeredOnStart: true
    onTriggered: root.lookupService()
  }

  IpcHandler {
    target: "eric.roundtrip"
    function open(): void { root.open() }
    function close(): void { root.close() }
    function show(): void { root.open() }
    function hide(): void { root.close() }
    function toggle(): void { root.toggle() }
    function netrun(): void { root.launch("/netrun/") }
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    centerFigures: false
    // md-radar, or md-lan-disconnect while the server is down.
    text: root.rt && root.rt.phase === "offline" ? "\u{F0319}" : "\u{F0437}"
    active: !!root.rt && root.rt.alert
    dimmed: !root.online
    tooltipText: {
      if (!root.rt || root.rt.phase === "connecting") return strings.t("tooltip.connecting")
      if (root.rt.phase === "offline") return strings.t("tooltip.offline")
      if (root.rt.alert) return strings.t("tooltip.alert")
      return strings.t("tooltip.online").arg(root.sum.devices.up).arg(root.sum.peers.up)
    }
    onPressed: function(mouseButton) {
      if (mouseButton === Qt.RightButton) root.launch("/netrun/")
      else root.toggle()
    }
  }

  component Label: Text {
    textFormat: Text.PlainText
    color: root.fg
    font.family: Style.font.family
    font.pixelSize: Style.font.body
    wrapMode: Text.Wrap
    width: parent ? parent.width : implicitWidth
  }

  component Heading: Label {
    font.pixelSize: Style.font.bodySmall
    font.bold: true
    color: root.dim
    topPadding: Style.space(4)
  }

  PopupCard {
    id: popup
    anchorItem: root
    bar: root.bar
    owner: root
    open: root.popupOpen
    contentWidth: popup.fittedContentWidth(Style.space(340))
    contentHeight: popup.fittedContentHeight(column.implicitHeight)

    Column {
      id: column
      width: parent.width
      spacing: Style.space(6)

      Label {
        text: strings.t("title")
        font.pixelSize: Style.font.subtitle
        font.bold: true
      }

      Label {
        color: root.dim
        font.pixelSize: Style.font.bodySmall
        text: {
          if (!root.rt || root.rt.phase === "connecting") return strings.t("status.connecting")
          if (root.rt.phase === "offline") return strings.t("status.offline").arg(root.rt.port)
          if (root.sum.scanning) return strings.t("status.scanning")
          return strings.t("status.online").arg(root.sum.cidr || "your LAN")
        }
      }

      Column {
        width: parent.width
        spacing: Style.space(2)
        visible: root.online

        Label {
          text: root.sum ? strings.tn("count.devices", root.sum.devices.total)
            .arg(Commons.I18n.formatNumber(root.sum.devices.up))
            .arg(Commons.I18n.formatNumber(root.sum.devices.total)) : ""
        }
        Label {
          visible: !!root.sum && root.sum.peers.total > 0
          text: root.sum ? strings.tn("count.peers", root.sum.peers.total)
            .arg(Commons.I18n.formatNumber(root.sum.peers.up))
            .arg(Commons.I18n.formatNumber(root.sum.peers.total)) : ""
        }
      }

      // What made the glyph urgent. Opening the card marks it seen, so this
      // shows the list that was new at the moment it opened.
      Column {
        id: fresh
        width: parent.width
        spacing: Style.space(2)
        visible: root.online && (freshDevices.count > 0 || freshPorts.count > 0)

        property var devices: []
        property var ports: []

        Connections {
          target: root
          function onPopupOpenChanged() {
            if (!root.popupOpen) return
            fresh.devices = root.rt ? root.rt.arrivals : []
            fresh.ports = root.rt ? root.rt.newExposed : []
          }
        }

        Heading { text: strings.t("section.new") }
        Repeater {
          id: freshDevices
          model: fresh.devices
          Label {
            required property var modelData
            color: root.bar ? root.bar.urgent : Commons.Color.urgent
            text: strings.t("new.device").arg(String(modelData.who || ""))
          }
        }
        Repeater {
          id: freshPorts
          model: fresh.ports
          Label {
            required property var modelData
            color: root.bar ? root.bar.urgent : Commons.Color.urgent
            text: strings.t("new.exposed").arg(String(modelData.who || "")).arg(modelData.port).arg(String(modelData.what || ""))
          }
        }
      }

      Column {
        width: parent.width
        spacing: Style.space(2)
        visible: root.online

        Heading { text: strings.t("section.exposed") }
        Label {
          visible: !!root.sum && root.sum.exposed.length === 0
          color: root.dim
          text: strings.t("exposed.none")
        }
        Repeater {
          model: root.sum ? root.sum.exposed.slice(0, root.exposedShown) : []
          Label {
            required property var modelData
            text: strings.t("exposed.row").arg(String(modelData.what || "")).arg(String(modelData.who || "")).arg(modelData.port)
          }
        }
        Label {
          readonly property int extra: root.sum ? root.sum.exposed.length - root.exposedShown : 0
          visible: extra > 0
          color: root.dim
          text: strings.tn("exposed.more", extra).arg(extra)
        }
      }

      Column {
        width: parent.width
        spacing: Style.space(2)
        visible: root.online

        Heading { text: strings.t("section.activity") }
        Label {
          text: {
            if (!root.sum) return ""
            var c = root.sum.crawler
            if (c.paused) return strings.t("crawler.paused")
            if (!c.who) return strings.t("crawler.idle")
            return strings.t("crawler.exploring").arg(String(c.who)).arg(Commons.I18n.formatNumber(Math.round(c.progress || 0)))
          }
        }
        Label {
          visible: !!root.sum && !!root.sum.latest
          color: root.dim
          font.pixelSize: Style.font.bodySmall
          text: root.sum && root.sum.latest ? String(root.sum.latest.text || "") : ""
        }
      }

      PanelSeparator {
        width: parent.width
        foreground: root.fg
      }

      Row {
        id: actions
        width: parent.width
        spacing: Style.space(6)
        readonly property real cell: (width - spacing * 2) / 3

        Button {
          width: actions.cell
          iconText: "\u{F0437}"
          text: strings.t("button.netrun")
          tooltipText: strings.t("tip.netrun")
          foreground: root.fg
          bordered: true
          enabled: root.online
          opacity: enabled ? 1 : 0.4
          onClicked: root.launch("/netrun/")
        }
        Button {
          width: actions.cell
          iconText: "\u{F034D}"
          text: strings.t("button.map")
          tooltipText: strings.t("tip.map")
          foreground: root.fg
          bordered: true
          enabled: root.online
          opacity: enabled ? 1 : 0.4
          onClicked: root.launch("/")
        }
        Button {
          width: actions.cell
          visible: root.online || !root.rt
          iconText: "\u{F0450}"
          text: strings.t("button.rescan")
          tooltipText: strings.t("tip.rescan")
          foreground: root.fg
          bordered: true
          enabled: root.online && !(root.sum && root.sum.scanning)
          opacity: enabled ? 1 : 0.4
          onClicked: if (root.rt) root.rt.rescan()
        }
        Button {
          width: actions.cell
          visible: !!root.rt && !root.online
          iconText: "\u{F040A}"
          text: strings.t("button.start")
          tooltipText: strings.t("tip.start")
          foreground: root.fg
          bordered: true
          enabled: root.rt && root.rt.phase === "offline"
          opacity: enabled ? 1 : 0.4
          onClicked: if (root.rt) root.rt.startServer()
        }
      }
    }
  }
}
