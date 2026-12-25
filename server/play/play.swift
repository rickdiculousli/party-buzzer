import AVFoundation
import Dispatch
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
player.enableRate = true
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

var windingDown = false
signal(SIGTERM, SIG_IGN)
let termSource = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
termSource.setEventHandler {
    guard !windingDown else { return }
    windingDown = true
    let steps = 21
    for i in 1...steps {
        let t = Float(i) / Float(steps)
        player.rate = max(0.5, 1.0 - 0.5 * t)
        player.volume = max(0.0, 1.0 - t)
        Thread.sleep(forTimeInterval: 0.02)
    }
    player.stop()
    exit(0)
}
termSource.resume()

FileHandle.standardOutput.write("playing\n".data(using: .utf8)!)

while player.isPlaying && !windingDown {
    RunLoop.main.run(mode: .default, before: Date().addingTimeInterval(0.02))
}
exit(0)
