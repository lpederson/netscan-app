package com.netscan.vpn

import org.junit.Assert.assertEquals
import org.junit.Test

class AllTimeTest {
  @Test
  fun keepCountingPastWhatTheLogKeeps() {
    ConnectionLog.clear()
    AllTime.clear()
    for (i in 0 until 6_000) {
      val flow = ConnectionLog.open(1_000L + i, 10_000 + i % 3, "tcp", "203.0.113.${i % 250}", 443)
      ConnectionLog.update(flow) {
        it.bytesOut += 10
        it.bytesIn += 100
      }
      if (i % 10 == 0) ConnectionLog.update(flow) { it.blocked = "test" }
      // Blocking it again doesn't count twice.
      if (i % 10 == 0) ConnectionLog.update(flow) { it.blocked = "test" }
      ConnectionLog.close(flow, 2_000L + i)
    }
    // The log keeps the latest 5,000; the totals saw all 6,000.
    assertEquals(5_000, ConnectionLog.totalsSince(0).connections)
    val totals = AllTime.toJson()
    assertEquals(6_000L, totals.getLong("connections"))
    assertEquals(600L, totals.getLong("connectionsBlocked"))
    assertEquals(60_000L, totals.getLong("bytesOut"))
    assertEquals(600_000L, totals.getLong("bytesIn"))
    assertEquals(3, totals.getInt("apps"))

    AllTime.clear()
    assertEquals(0L, AllTime.toJson().getLong("connections"))
  }
}
