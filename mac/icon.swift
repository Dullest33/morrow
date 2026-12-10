// Draws the app icon: swift mac/icon.swift <out.png> (1024×1024)
import AppKit
let size = 1024.0
let img = NSImage(size: NSSize(width: size, height: size))
img.lockFocus()
let inset = 100.0
let rect = NSRect(x: inset, y: inset, width: size - 2 * inset, height: size - 2 * inset)
let shape = NSBezierPath(roundedRect: rect, xRadius: 185, yRadius: 185)
NSGraphicsContext.current?.saveGraphicsState()
let shadow = NSShadow(); shadow.shadowBlurRadius = 24; shadow.shadowOffset = NSSize(width: 0, height: -10)
shadow.shadowColor = NSColor.black.withAlphaComponent(0.25); shadow.set()
NSGradient(starting: NSColor(srgbRed: 0.33, green: 0.52, blue: 0.40, alpha: 1),
           ending: NSColor(srgbRed: 0.20, green: 0.36, blue: 0.27, alpha: 1))!.draw(in: shape, angle: -90)
NSGraphicsContext.current?.restoreGraphicsState()
// page with lines and a check
let page = NSBezierPath(roundedRect: NSRect(x: 290, y: 250, width: 444, height: 524), xRadius: 44, yRadius: 44)
NSColor(srgbRed: 0.98, green: 0.97, blue: 0.94, alpha: 1).setFill(); page.fill()
NSColor(srgbRed: 0.80, green: 0.78, blue: 0.72, alpha: 1).setFill()
for y in [600.0, 500.0, 400.0] { NSBezierPath(roundedRect: NSRect(x: 470, y: y, width: 190, height: 28), xRadius: 14, yRadius: 14).fill() }
let check = NSBezierPath()
check.move(to: NSPoint(x: 352, y: 618)); check.line(to: NSPoint(x: 388, y: 580)); check.line(to: NSPoint(x: 438, y: 650))
check.lineWidth = 30; check.lineCapStyle = .round; check.lineJoinStyle = .round
NSColor(srgbRed: 0.85, green: 0.58, blue: 0.17, alpha: 1).setStroke(); check.stroke()
NSColor(srgbRed: 0.80, green: 0.78, blue: 0.72, alpha: 1).setStroke()
for y in [514.0, 414.0] {
  let box = NSBezierPath(roundedRect: NSRect(x: 360, y: y - 22, width: 70, height: 70), xRadius: 14, yRadius: 14)
  box.lineWidth = 14; box.stroke()
}
img.unlockFocus()
let rep = NSBitmapImageRep(data: img.tiffRepresentation!)!
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
