import AVFoundation
import Foundation

let args = CommandLine.arguments
let standby = args.count > 2 && args[1] == "--standby"
let fileArg = standby ? args[2] : (args.count > 1 ? args[1] : nil)
guard let path = fileArg else {
    FileHandle.standardError.write("usage: play [--standby] <audio-file> [fromSeconds]\n".data(using: .utf8)!)
    exit(2)
}
guard let player = try? AVAudioPlayer(contentsOf: URL(fileURLWithPath: path)) else {
    FileHandle.standardError.write("cannot open \(path)\n".data(using: .utf8)!)
    exit(1)
}
player.prepareToPlay()
if !standby, args.count > 2, let from = Double(args[2]) {
    player.currentTime = min(max(0, from), player.duration)
}
if standby {
    FileHandle.standardOutput.write("ready\n".data(using: .utf8)!)
    guard readLine() != nil else { exit(0) }
}
guard player.play() else {
    FileHandle.standardError.write("cannot play\n".data(using: .utf8)!)
    exit(1)
}

FileHandle.standardOutput.write("playing\n".data(using: .utf8)!)

while player.isPlaying {
    RunLoop.main.run(mode: .default, before: Date().addingTimeInterval(0.02))
}
exit(0)
