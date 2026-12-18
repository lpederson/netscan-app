package com.netscan.vpn

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AlertsTest {
  private val entries =
    Alerts.parse("""[{"suffix":"mspy.com","what":"a stalkerware vendor","name":"mSpy"},{"suffix":"Cuebiq.com","what":"a location data broker","name":"Cuebiq"}]""")

  @Test
  fun matchesWatchedDomainsAndTheirSubdomains() {
    assertEquals("mSpy", Alerts.match("api.mspy.com.", entries)?.name)
    assertEquals("mSpy", Alerts.match("MSPY.com", entries)?.name)
    assertEquals("a location data broker", Alerts.match("sdk.cuebiq.com", entries)?.what)
    assertNull(Alerts.match("notmspy.com", entries))
    assertNull(Alerts.match("example.com", entries))
    assertEquals("a Tor hidden service", Alerts.match("abc.onion", entries)?.what)
  }
}
