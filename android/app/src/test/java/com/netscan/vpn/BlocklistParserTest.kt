package com.netscan.vpn

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BlocklistParserTest {
  @Test
  fun readsCommonFormats() {
    val text =
      """
      # A hosts file
      127.0.0.1 localhost
      0.0.0.0 0.0.0.0
      0.0.0.0 Ads.Example.com   # trailing comment
      127.0.0.1	tracker.example.net
      :: v6.example.org
      plain.example.io
      *.wild.example.co.uk
      ||adblock.example.com^
      ||path.example.com/ads^
      ||options.example.com^${'$'}third-party
      ! adblock comment
      [Adblock Plus 2.0]
      192.168.1.5 lan.example.com
      not a domain
      -bad.example.com
      x
      """.trimIndent()
    assertEquals(
      setOf(
        "ads.example.com",
        "tracker.example.net",
        "v6.example.org",
        "plain.example.io",
        "wild.example.co.uk",
        "adblock.example.com",
      ),
      BlocklistParser.parse(text.lineSequence()),
    )
  }

  @Test
  fun stopsAtTheLimit() {
    val lines = (1..100).asSequence().map { "d$it.example.com" }
    assertEquals(10, BlocklistParser.parse(lines, limit = 10).size)
  }

  @Test
  fun rejectsSingleLabelsAndIps() {
    assertNull(BlocklistParser.domainOf("com"))
    assertNull(BlocklistParser.domainOf("0.0.0.0 10.0.0.1"))
  }
}
