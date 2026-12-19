// swift-tools-version: 6.1
import PackageDescription

let package = Package(
    name: "LeadHunter",
    platforms: [.iOS(.v17), .macOS(.v14)],
    dependencies: [
        .package(url: "https://github.com/supabase/supabase-swift.git", exact: "2.55.8")
    ],
    targets: [
        .executableTarget(
            name: "LeadHunter",
            dependencies: [.product(name: "Supabase", package: "supabase-swift")]
        ),
        .testTarget(name: "LeadHunterTests", dependencies: ["LeadHunter"])
    ]
)
