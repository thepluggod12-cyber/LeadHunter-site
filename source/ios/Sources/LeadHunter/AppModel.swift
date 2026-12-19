import Foundation
import Observation
import Supabase

private struct WorkspaceRow: Decodable {
    let data: [String: JSONValue]
    let version: Int64
}

private struct SaveParameters: Encodable {
    let p_data: [String: JSONValue]
    let p_expected_version: Int64
}

@MainActor
@Observable
final class AppModel {
    enum Phase { case setup, loading, signedOut, signedIn }

    private(set) var phase: Phase = .loading
    private(set) var workspace: Workspace?
    private(set) var email = ""
    private(set) var busy = false
    var message = ""
    private let client: SupabaseClient?

    init(bundle: Bundle = .main) {
        let host = bundle.object(forInfoDictionaryKey: "SupabaseHost") as? String ?? ""
        let key = bundle.object(forInfoDictionaryKey: "SupabasePublishableKey") as? String ?? ""
        if Self.isPublicKey(key), !host.isEmpty, !host.contains("/"),
           let url = URL(string: "https://\(host)"), url.host == host {
            client = SupabaseClient(supabaseURL: url, supabaseKey: key)
        } else {
            client = nil
            phase = .setup
        }
    }

    private static func isPublicKey(_ key: String) -> Bool {
        if key.hasPrefix("sb_publishable_") { return true }
        let parts = key.split(separator: ".")
        guard parts.count == 3 else { return false }
        var payload = String(parts[1]).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        payload += String(repeating: "=", count: (4 - payload.count % 4) % 4)
        guard let data = Data(base64Encoded: payload),
              let value = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return value["role"] as? String == "anon"
    }

    func restore() async {
        guard let client else { return }
        guard client.auth.currentSession != nil else { phase = .signedOut; return }
        do {
            let session = try await client.auth.session
            email = session.user.email ?? ""
            await load()
        } catch {
            message = "Could not restore your session: \(error.localizedDescription)"
            phase = .signedOut
        }
    }

    func authenticate(email: String, password: String, createAccount: Bool) async {
        guard let client, !busy else { return }
        busy = true
        message = ""
        defer { busy = false }
        do {
            if createAccount {
                let result = try await client.auth.signUp(email: email.trimmingCharacters(in: .whitespacesAndNewlines), password: password)
                guard result.session != nil else {
                    message = "Check your email to confirm your account, then return here and sign in."
                    return
                }
            } else {
                try await client.auth.signIn(email: email.trimmingCharacters(in: .whitespacesAndNewlines), password: password)
            }
            self.email = client.auth.currentUser?.email ?? email
            await load()
        } catch {
            message = "Could not sign in: \(error.localizedDescription)"
        }
    }

    func load() async {
        guard let client else { return }
        phase = .loading
        do {
            let rows: [WorkspaceRow] = try await client.from("workspaces").select("data,version").execute().value
            guard rows.count <= 1 else { throw WorkspaceError.invalidData }
            let value = rows.first.map { Workspace(data: $0.data, version: $0.version) } ?? .empty
            guard value.version >= 0 else { throw WorkspaceError.invalidData }
            _ = try value.prospects()
            workspace = value
            phase = .signedIn
            message = ""
        } catch {
            workspace = nil
            phase = .signedIn
            message = "Could not load your workspace: \(error.localizedDescription)"
        }
    }

    func save(_ prospect: Prospect, isNew: Bool) async -> Bool {
        guard let client, var updated = workspace, !busy else { return false }
        busy = true
        message = ""
        defer { busy = false }
        do {
            if isNew { try updated.add(prospect) } else { try updated.update(prospect) }
            let nextVersion: Int64 = try await client.rpc("save_workspace", params: SaveParameters(
                p_data: updated.data, p_expected_version: updated.version
            )).execute().value
            guard nextVersion > updated.version else { throw WorkspaceError.invalidData }
            updated.version = nextVersion
            workspace = updated
            return true
        } catch {
            message = "Your changes were not confirmed saved: \(error.localizedDescription). Keep this editor open, copy your text if needed, and reload before retrying a conflict."
            return false
        }
    }

    func signOut() async {
        guard let client, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            try await client.auth.signOut(scope: .local)
            workspace = nil
            email = ""
            message = ""
            phase = .signedOut
        } catch {
            message = "Could not sign out: \(error.localizedDescription)"
        }
    }
}
