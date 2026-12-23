import AVFoundation
import CoreVideo
// Makes the two test videos from made-up music, as an iPhone would save them (QuickTime, AAC sound):
//   swiftc -O make-video.swift -o make-video
//   make-video demo.wav demo.mov h264 -2.5        (the "teacher": the music starts 2.5 seconds in)
//   make-video practice.wav practice.mov hevc 8   ("her", in a noisy room, from 8 seconds into the song)
// The bar across the picture shows the song's time, so two videos in step show it in the same place.
let a = CommandLine.arguments
let input = URL(fileURLWithPath: a[1]), out = URL(fileURLWithPath: a[2]); let codec: AVVideoCodecType = a[3] == "hevc" ? .hevc : .h264
let songAt = Double(a[4])!
try? FileManager.default.removeItem(at: out)
let w = try! AVAssetWriter(outputURL: out, fileType: a[2].hasSuffix("mov") ? .mov : .mp4)
let W = 192, H = 108
let v = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: codec, AVVideoWidthKey: W, AVVideoHeightKey: H])
let ad = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: v, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
let s = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 22050, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 48000])
w.add(v); w.add(s)
let asset = AVURLAsset(url: input); let len = CMTimeGetSeconds(asset.duration); let r = try! AVAssetReader(asset: asset)
let ro = AVAssetReaderTrackOutput(track: asset.tracks(withMediaType: .audio)[0], outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM])
r.add(ro); r.startReading(); w.startWriting(); w.startSession(atSourceTime: .zero)
let g = DispatchGroup(); g.enter(); g.enter()
var f = 0; let frames = Int(len * 30)
v.requestMediaDataWhenReady(on: DispatchQueue(label: "v")) {
  while v.isReadyForMoreMediaData {
    if f >= frames { v.markAsFinished(); g.leave(); return }
    var pb: CVPixelBuffer?; CVPixelBufferPoolCreatePixelBuffer(nil, ad.pixelBufferPool!, &pb); CVPixelBufferLockBaseAddress(pb!, [])
    let p = CVPixelBufferGetBaseAddress(pb!)!.assumingMemoryBound(to: UInt8.self), bpr = CVPixelBufferGetBytesPerRow(pb!)
    let song = songAt + Double(f) / 30; let bar = song < 0 ? -99 : Int(song * 24) % W
    for y in 0..<H { for x in 0..<W { let o = y * bpr + x * 4; let on = abs(x - bar) < 6; p[o] = on ? 255 : 90; p[o+1] = on ? 220 : 40; p[o+2] = on ? 120 : UInt8(y); p[o+3] = 255 } }
    CVPixelBufferUnlockBaseAddress(pb!, []); ad.append(pb!, withPresentationTime: CMTime(value: CMTimeValue(f), timescale: 30)); f += 1
  }
}
s.requestMediaDataWhenReady(on: DispatchQueue(label: "s")) {
  while s.isReadyForMoreMediaData {
    guard let b = ro.copyNextSampleBuffer() else { s.markAsFinished(); g.leave(); return }
    s.append(b)
  }
}
g.wait(); let d = DispatchSemaphore(value: 0); w.finishWriting { d.signal() }; d.wait()
print(a[2], w.status == .completed ? "ok" : "\(String(describing: w.error))")
