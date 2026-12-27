// Long-running text recogniser using macOS's Vision framework, all on this machine.
// stdin: repeated [4-byte big-endian length][PNG bytes]. stdout: one line of text per image.
import AppKit
import Vision

let input = FileHandle.standardInput

func read(_ count: Int) -> Data? {
    var data = Data()
    while data.count < count {
        let chunk = input.readData(ofLength: count - data.count)
        if chunk.isEmpty { return nil }
        data.append(chunk)
    }
    return data
}

while let header = read(4) {
    let length = header.reduce(0) { $0 << 8 | Int($1) }
    guard length > 0, length < 20_000_000, let png = read(length) else { break }
    var text = ""
    autoreleasepool {
        if let image = NSBitmapImageRep(data: png)?.cgImage {
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = false
            try? VNImageRequestHandler(cgImage: image).perform([request])
            text = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "  ")
        }
    }
    print(text)
    fflush(stdout)
}
