import AVFoundation
import ImageIO
// Puts drawn pictures and a sound together, as an iPhone would save them (QuickTime, AAC sound):
//   swiftc -O make-dance-video.swift -o make-dance-video
//   make-dance-video FOLDER sound.wav out.mov h264|hevc 15    (pictures 0000.png, 0001.png… in the folder)
// make-dance-video.mjs draws the pictures and runs it.
let a = CommandLine.arguments; let dir = a[1], input = URL(fileURLWithPath: a[2]), out = URL(fileURLWithPath: a[3]); let codec: AVVideoCodecType = a[4] == "hevc" ? .hevc : .h264; let fps = Int32(a[5])!
let names = try! FileManager.default.contentsOfDirectory(atPath: dir).filter { $0.hasSuffix(".png") }.sorted()
func image(_ n: String) -> CGImage { let s = CGImageSourceCreateWithURL(URL(fileURLWithPath: dir + "/" + n) as CFURL, nil)!; return CGImageSourceCreateImageAtIndex(s, 0, nil)! }
let one = image(names[0]); let W = a.count > 6 ? Int(a[6])! : one.width, H = a.count > 7 ? Int(a[7])! : one.height; let loops = a.count > 8 ? Int(a[8])! : 1
try? FileManager.default.removeItem(at: out)
let w = try! AVAssetWriter(outputURL: out, fileType: .mov)
let v = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: codec, AVVideoWidthKey: W, AVVideoHeightKey: H] )
let ad = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: v, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
let s = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 22050, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 48000])
w.add(v); w.add(s); let asset = AVURLAsset(url: input); let r = try! AVAssetReader(asset: asset); let ro = AVAssetReaderTrackOutput(track: asset.tracks(withMediaType: .audio)[0], outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM])
r.add(ro); r.startReading(); w.startWriting(); w.startSession(atSourceTime: .zero); let g = DispatchGroup(); g.enter(); g.enter(); var f = 0; let N = names.count * loops
v.requestMediaDataWhenReady(on: DispatchQueue(label: "v")) { while v.isReadyForMoreMediaData { if f >= N { v.markAsFinished(); g.leave(); return }
  autoreleasepool { var pb: CVPixelBuffer?; CVPixelBufferPoolCreatePixelBuffer(nil, ad.pixelBufferPool!, &pb); CVPixelBufferLockBaseAddress(pb!, [])
    let c = CGContext(data: CVPixelBufferGetBaseAddress(pb!), width: W, height: H, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(pb!), space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    c.draw(image(names[f % names.count]), in: CGRect(x: 0, y: 0, width: W, height: H)); CVPixelBufferUnlockBaseAddress(pb!, []); ad.append(pb!, withPresentationTime: CMTime(value: CMTimeValue(f), timescale: fps)); f += 1 } } }
s.requestMediaDataWhenReady(on: DispatchQueue(label: "s")) { while s.isReadyForMoreMediaData { guard let b = ro.copyNextSampleBuffer() else { s.markAsFinished(); g.leave(); return }; s.append(b) } }
g.wait(); let d = DispatchSemaphore(value: 0); w.finishWriting { d.signal() }; d.wait(); print(a[3], w.status == .completed ? "ok" : "\(String(describing: w.error))")
