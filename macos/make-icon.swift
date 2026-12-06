// SVG 아이콘을 macOS 규격(1024 캔버스, 824 아트워크 + 그림자) PNG로 렌더링한다.
// 사용: swift make-icon.swift <icon.svg> <out.png>
import AppKit

let args = CommandLine.arguments
let flat = args.count == 4 && args[3] == "--flat" // 아이폰용: 여백·그림자 없이 꽉 채움
guard args.count >= 3, let svg = NSImage(contentsOfFile: args[1]) else {
    FileHandle.standardError.write("usage: make-icon <svg> <png>\n".data(using: .utf8)!)
    exit(1)
}
let size = 1024
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8, samplesPerPixel: 4,
                           hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let shadow = NSShadow()
shadow.shadowColor = NSColor.black.withAlphaComponent(0.28)
shadow.shadowBlurRadius = 24
shadow.shadowOffset = NSSize(width: 0, height: -10)
if flat {
    NSColor(red: 0.98, green: 0.976, blue: 0.965, alpha: 1).setFill()
    NSRect(x: 0, y: 0, width: size, height: size).fill()
    // 둥근 모서리 바깥까지 채우려고 조금 키워서 그린다
    svg.draw(in: NSRect(x: -40, y: -40, width: size + 80, height: size + 80))
} else {
    shadow.set()
    svg.draw(in: NSRect(x: 100, y: 100, width: 824, height: 824))
}
NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[2]))
