import XCTest
@testable import LeadHunter

final class WorkspaceTests: XCTestCase {
    func testEditingPreservesOtherWorkspaceAndProspectData() throws {
        var workspace = Workspace(data: [
            "prospects": .array([.object([
                "id": .string("one"), "name": .string("Jane"), "company": .string("Example"),
                "role": .string("Owner"), "email": .string("jane@example.test"),
                "location": .string("Seattle"), "status": .string("New"), "draft": .string("Hi"),
                "point": .object(["lat": .number(47.6), "lon": .number(-122.3)]),
                "futureField": .string("preserved")
            ])]),
            "deletedSampleIds": .array([]), "businessProfile": .object(["future": .bool(true)]),
            "territories": .array([.object(["name": .string("West")])]),
            "futureWorkspaceField": .integer(7)
        ], version: 1)
        var prospect = try XCTUnwrap(workspace.prospects().first)
        prospect.name = "Janet"
        try workspace.update(prospect)
        XCTAssertEqual(workspace.data["futureWorkspaceField"], .integer(7))
        XCTAssertEqual(workspace.data["territories"], .array([.object(["name": .string("West")])]))
        guard case .array(let values) = workspace.data["prospects"],
              case .object(let fields) = values[0] else { return XCTFail("Missing prospect") }
        XCTAssertEqual(fields["futureField"], .string("preserved"))
        XCTAssertNotNil(fields["point"])
    }

    func testLocationChangeClearsPinAndOldWorkspaceGainsTerritories() throws {
        var workspace = Workspace(data: [
            "prospects": .array([.object([
                "id": .string("one"), "name": .string("Jane"), "company": .string("Example"),
                "role": .string("Owner"), "email": .string(""), "location": .string("Seattle"),
                "status": .string("New"), "draft": .string(""),
                "point": .object(["lat": .number(47.6), "lon": .number(-122.3)])
            ])]),
            "deletedSampleIds": .array([]), "businessProfile": .null
        ], version: 1)
        var prospect = try XCTUnwrap(workspace.prospects().first)
        prospect.location = "Portland"
        try workspace.update(prospect)
        guard case .array(let values) = workspace.data["prospects"],
              case .object(let fields) = values[0] else { return XCTFail("Missing prospect") }
        XCTAssertNil(fields["point"])
        XCTAssertEqual(workspace.data["territories"], .array([]))
    }

    func testInvalidProspectsAreNotSilentlyDiscarded() {
        var workspace = Workspace.empty
        workspace.data["prospects"] = .array([.object(["id": .string("one")])])
        XCTAssertThrowsError(try workspace.prospects())
    }
}
