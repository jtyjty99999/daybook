import AppKit
let logo = NSImage(contentsOfFile:"public/icon.svg")!
func chunk(_ key:String,_ data:Data) -> Data {
    var length = UInt32(data.count+8).bigEndian
    return Data(key.utf8) + Data(bytes:&length,count:4) + data
}
var icons = Data()
let names = [16:["icp4","ic11"],32:["icp5","ic12"],128:["ic07","ic13"],256:["ic08","ic14"],512:["ic09","ic10"]]
for size in [16,32,128,256,512] {
    for scale in [1,2] {
        let px = size * scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil, pixelsWide:px, pixelsHigh:px, bitsPerSample:8, samplesPerPixel:4, hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:bitmap)
        let inset = CGFloat(px)*0.075
        logo.draw(in:NSRect(x:inset,y:inset,width:CGFloat(px)-2*inset,height:CGFloat(px)-2*inset))
        NSGraphicsContext.restoreGraphicsState()
        icons.append(chunk(names[size]![scale-1],bitmap.representation(using:.png,properties:[:])!))
    }
}
try chunk("icns",icons).write(to:URL(fileURLWithPath:CommandLine.arguments[1]))
