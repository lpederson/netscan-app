package com.netscan.vpn

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class BlockPolicyTest {
  /** shared/block-policy-cases.json, also run by the TypeScript decider. */
  private val fixture = JSONObject(File("../../shared/block-policy-cases.json").readText())

  @Test
  fun agreesWithTheSharedCases() {
    val policy = BlockStore.parseConfig(fixture.getJSONObject("config"), emptyMap())
    val cases = fixture.getJSONArray("cases")
    assertTrue(cases.length() > 5)
    for (i in 0 until cases.length()) {
      val c = cases.getJSONObject(i)
      val packages = c.getJSONArray("packages").let { a -> (0 until a.length()).map { a.getString(it) } }
      val decision = policy.decide(c.getString("domain"), c.getInt("uid"), packages, now = 1)
      val label = "${c.getString("domain")} by ${c.getInt("uid")}"
      if (c.isNull("expect")) {
        assertNull(label, decision)
      } else {
        val expect = c.getJSONObject("expect")
        assertEquals(label, BlockPolicy.Decision(expect.getBoolean("block"), expect.getString("reason")), decision)
      }
    }
  }

  @Test
  fun agreesWithTheSharedConnectionCases() {
    val policy = BlockStore.parseConfig(fixture.getJSONObject("config"), emptyMap())
    val cases = fixture.getJSONArray("connections")
    assertTrue(cases.length() > 5)
    fun strings(a: org.json.JSONArray) = (0 until a.length()).map { a.getString(it) }
    for (i in 0 until cases.length()) {
      val c = cases.getJSONObject(i)
      val decision =
        policy.decideConnection(
          c.getString("ip"), strings(c.getJSONArray("sure")), strings(c.getJSONArray("hints")),
          c.getInt("uid"), strings(c.getJSONArray("packages")), now = 1,
        )
      val label = "${c.getString("ip")} $c"
      if (c.isNull("expect")) {
        assertNull(label, decision)
      } else {
        val expect = c.getJSONObject("expect")
        assertEquals(label, BlockPolicy.Decision(expect.getBoolean("block"), expect.getString("reason")), decision)
      }
    }
    // Address rules never match a lookup.
    assertNull(policy.decide("203.0.113.5", 10200, emptyList(), now = 1))
  }

  @Test
  fun blocklistsBlockConnectionsBySureNamesOnly() {
    val policy = BlockPolicy(enabled = true, lists = mapOf("Ads" to setOf("ads.example.net")))
    assertEquals("Blocklist: Ads", policy.decideConnection("1.1.1.1", listOf("x.ads.example.net"), emptyList(), 1, emptyList(), 0)!!.reason)
    assertNull(policy.decideConnection("1.1.1.1", emptyList(), listOf("ads.example.net"), 1, emptyList(), 0))
  }

  @Test
  fun readsTheOtherSettings() {
    val config = JSONObject(fixture.getJSONObject("config").toString())
      .put("response", "null")
      .put("pausedUntil", 500L)
    val policy = BlockStore.parseConfig(config, emptyMap())
    assertTrue(policy.nullAddress)
    assertTrue(policy.uncloak)
    assertFalse(policy.isActive(499))
    assertNull(policy.decide("example.org", 1, emptyList(), now = 499))
    assertTrue(policy.decide("example.org", 1, emptyList(), now = 500)!!.block)
    val off = BlockStore.parseConfig(JSONObject(config.toString()).put("enabled", false), emptyMap())
    assertNull(off.decide("example.org", 1, emptyList(), now = 500))
  }

  private fun rule(pattern: String, allow: Boolean, priority: Int, uid: Int? = null) =
    BlockPolicy.Rule(pattern, true, allow, uid, emptyList(), priority, "rule $pattern")

  @Test
  fun blocklistsBlockDomainsAndSubdomains() {
    val policy = BlockPolicy(enabled = true, lists = mapOf("Ads" to setOf("ads.example.net")))
    assertEquals(BlockPolicy.Decision(true, "Blocklist: Ads"), policy.decide("ads.example.net", 1, emptyList(), 0))
    assertEquals(BlockPolicy.Decision(true, "Blocklist: Ads"), policy.decide("x.y.ads.example.net", 1, emptyList(), 0))
    assertNull(policy.decide("example.net", 1, emptyList(), 0))
    assertNull(policy.decide("bads.example.net", 1, emptyList(), 0))
  }

  @Test
  fun anyHigherRuleBeatsALoweredListButAllowsBelowDoNot() {
    val lists = mapOf("Ads" to setOf("ads.example.net"))
    // A trusted site or your rule (above the list) lets it through.
    val allowed = BlockPolicy(enabled = true, rules = listOf(rule("example.net", true, 1520)), lists = lists)
    assertEquals(BlockPolicy.Decision(false, "rule example.net"), allowed.decide("ads.example.net", 1, emptyList(), 0))
    // A category block (above the list) gives its own reason.
    val category = BlockPolicy(enabled = true, rules = listOf(rule("ads.example.net", false, 1030)), lists = lists)
    assertEquals("rule ads.example.net", category.decide("ads.example.net", 1, emptyList(), 0)!!.reason)
    // Nothing ranks below lists today, but a lower allow must not undo one.
    val lower = BlockPolicy(enabled = true, rules = listOf(rule("example.net", true, 100)), lists = lists)
    assertEquals("Blocklist: Ads", lower.decide("ads.example.net", 1, emptyList(), 0)!!.reason)
  }
}
