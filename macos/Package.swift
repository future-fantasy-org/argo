// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "ArgoMac",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .library(name: "ArgoCore", targets: ["ArgoCore"]),
        .executable(name: "ArgoMac", targets: ["ArgoMac"])
    ],
    targets: [
        .target(
            name: "ArgoCore",
            path: "Sources/ArgoCore"
        ),
        .executableTarget(
            name: "ArgoMac",
            dependencies: ["ArgoCore"],
            path: "Sources/ArgoMac",
            resources: [
                .process("Resources")
            ]
        ),
        .executableTarget(
            name: "ArgoCoreTests",
            dependencies: ["ArgoCore"],
            path: "Tests/ArgoCoreTests"
        )
    ]
)
