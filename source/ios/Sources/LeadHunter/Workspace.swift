import Foundation

enum JSONValue: Codable, Equatable, Sendable {
    case object([String: JSONValue])
    case array([JSONValue])
    case string(String)
    case integer(Int64)
    case number(Double)
    case bool(Bool)
    case null

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() { self = .null }
        else if let value = try? container.decode(Bool.self) { self = .bool(value) }
        else if let value = try? container.decode(Int64.self) { self = .integer(value) }
        else if let value = try? container.decode(Double.self) { self = .number(value) }
        else if let value = try? container.decode(String.self) { self = .string(value) }
        else if let value = try? container.decode([JSONValue].self) { self = .array(value) }
        else { self = .object(try container.decode([String: JSONValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .object(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .string(let value): try container.encode(value)
        case .integer(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .bool(let value): try container.encode(value)
        case .null: try container.encodeNil()
        }
    }

    var string: String? {
        guard case .string(let value) = self else { return nil }
        return value
    }
}

enum WorkspaceError: LocalizedError {
    case invalidData
    case prospectNotFound

    var errorDescription: String? {
        switch self {
        case .invalidData: "The workspace contains data this version cannot safely edit."
        case .prospectNotFound: "The prospect no longer exists. Reload your workspace."
        }
    }
}

struct Prospect: Identifiable, Equatable {
    let id: String
    var name: String
    var company: String
    var role: String
    var email: String
    var location: String
    var status: String
    var draft: String

    init(id: String = UUID().uuidString.lowercased(), name: String = "", company: String = "",
         role: String = "", email: String = "", location: String = "",
         status: String = "New", draft: String = "") {
        self.id = id
        self.name = name
        self.company = company
        self.role = role
        self.email = email
        self.location = location
        self.status = status
        self.draft = draft
    }

    init(fields: [String: JSONValue]) throws {
        guard let id = fields["id"]?.string, !id.isEmpty,
              let name = fields["name"]?.string,
              let company = fields["company"]?.string,
              let role = fields["role"]?.string,
              let email = fields["email"]?.string,
              let location = fields["location"]?.string,
              let status = fields["status"]?.string,
              ["New", "Contacted", "Qualified"].contains(status),
              let draft = fields["draft"]?.string else {
            throw WorkspaceError.invalidData
        }
        self.id = id
        self.name = name
        self.company = company
        self.role = role
        self.email = email
        self.location = location
        self.status = status
        self.draft = draft
    }
}

struct Workspace: Sendable {
    var data: [String: JSONValue]
    var version: Int64

    static var empty: Workspace {
        Workspace(data: [
            "prospects": .array([]),
            "deletedSampleIds": .array([]),
            "businessProfile": .null,
            "territories": .array([])
        ], version: 0)
    }

    func prospects() throws -> [Prospect] {
        guard case .array(let values) = data["prospects"] else { throw WorkspaceError.invalidData }
        return try values.map { value in
            guard case .object(let fields) = value else { throw WorkspaceError.invalidData }
            return try Prospect(fields: fields)
        }

        mutating func add(_ prospect: Prospect) throws {
            guard case .array(var values) = data["prospects"] else { throw WorkspaceError.invalidData }
            let initials = prospect.name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined().uppercased()
            values.insert(.object([
                "id": .string(prospect.id), "name": .string(prospect.name),
                "company": .string(prospect.company), "role": .string(prospect.role),
                "email": .string(prospect.email), "location": .string(prospect.location),
                "status": .string(prospect.status), "draft": .string(prospect.draft),
                "industry": .string(""), "website": .string(""),
                "employees": .string("Not listed"), "score": .integer(50),
                "source": .string("Manual"), "signal": .string(""), "about": .string(""),
                "initials": .string(initials), "color": .string("blue"), "sourceId": .string("")
            ]), at: 0)
            data["prospects"] = .array(values)
            if data["territories"] == nil { data["territories"] = .array([]) }
        }
    }

    mutating func update(_ prospect: Prospect) throws {
        guard case .array(var values) = data["prospects"],
              let index = values.firstIndex(where: {
                  if case .object(let fields) = $0 { return fields["id"]?.string == prospect.id }
                  return false
              }), case .object(var fields) = values[index] else {
            throw WorkspaceError.prospectNotFound
        }
        if fields["location"]?.string != prospect.location { fields.removeValue(forKey: "point") }
        fields["name"] = .string(prospect.name)
        fields["company"] = .string(prospect.company)
        fields["role"] = .string(prospect.role)
        fields["email"] = .string(prospect.email)
        fields["location"] = .string(prospect.location)
        fields["status"] = .string(prospect.status)
        fields["draft"] = .string(prospect.draft)
        values[index] = .object(fields)
        data["prospects"] = .array(values)
        if data["territories"] == nil { data["territories"] = .array([]) }
    }
}
