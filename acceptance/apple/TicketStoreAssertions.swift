import Foundation
import SQLite3
import XCTest

func assertSignedOffSideTicket(
    in dataDir: URL,
    prompt: String,
    file: StaticString = #filePath,
    line: UInt = #line
) {
    var db: OpaquePointer?
    defer { if let db { _ = sqlite3_close(db) } }
    let openCode = sqlite3_open_v2(
        dataDir.appendingPathComponent("argo.sqlite").path,
        &db,
        SQLITE_OPEN_READONLY,
        nil
    )
    guard openCode == SQLITE_OK, let openDB = db else {
        XCTFail("Failed to open argo.sqlite read-only (SQLite code \(openCode))", file: file, line: line)
        return
    }
    _ = sqlite3_busy_timeout(openDB, 1000)
    let sql = "SELECT json_extract(document, '$.prompt') FROM tickets WHERE stage='ended' AND json_extract(document, '$.chatKind')='side' AND json_extract(document, '$.outcome')='completed'"
    var stmt: OpaquePointer?
    defer { if let stmt { _ = sqlite3_finalize(stmt) } }
    let prepareCode = sqlite3_prepare_v2(openDB, sql, -1, &stmt, nil)
    guard prepareCode == SQLITE_OK, let prepared = stmt else {
        XCTFail("Failed to prepare signed-off ticket query (SQLite code \(prepareCode))", file: file, line: line)
        return
    }
    var stepCode = sqlite3_step(prepared)
    while stepCode == SQLITE_ROW {
        if let text = sqlite3_column_text(prepared, 0), String(cString: text) == prompt { return }
        stepCode = sqlite3_step(prepared)
    }
    let reason = stepCode == SQLITE_DONE
        ? "Expected signed-off Side ticket in argo.sqlite with stage=ended and outcome=completed"
        : "Failed stepping signed-off ticket query (SQLite code \(stepCode))"
    XCTFail(reason, file: file, line: line)
}
