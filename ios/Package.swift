// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "ArgoIOS",
    platforms: [
        .iOS(.v17),
        .macOS(.v14)
    ],
    products: [
        .library(name: "ArgoIOSCore", targets: ["ArgoIOSCore"])
    ],
    targets: [
        .target(
            name: "ArgoIOSCore",
            path: "Sources/ArgoIOSCore"
        ),
        .executableTarget(
            name: "ArgoIOSCoreTests",
            dependencies: ["ArgoIOSCore"],
            path: "Tests/ArgoIOSCoreTests"
        )
    ]
)
