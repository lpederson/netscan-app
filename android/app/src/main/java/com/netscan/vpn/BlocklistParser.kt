package com.netscan.vpn

/**
 * Reads the common blocklist formats into a set of domains:
 *   hosts files       0.0.0.0 ads.example.com   (or 127.0.0.1, ::)
 *   plain lists       ads.example.com
 *   wildcard lists    *.ads.example.com
 *   Adblock-style     ||ads.example.com^
 * Comments (#, !) and anything else are skipped.
 */
object BlocklistParser {
  private val DOMAIN = Regex("^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\\.)+[a-z0-9-]{2,63}$")
  private val NOT_DOMAINS = setOf("localhost", "localhost.localdomain", "local", "broadcasthost", "ip6-localhost", "ip6-loopback")
  private val ADDRESSES = setOf("0.0.0.0", "127.0.0.1", "::", "::1", "0")

  fun parse(lines: Sequence<String>, limit: Int = Int.MAX_VALUE): Set<String> {
    val out = HashSet<String>()
    for (raw in lines) {
      if (out.size >= limit) break
      domainOf(raw)?.let { out += it }
    }
    return out
  }

  fun domainOf(raw: String): String? {
    var line = raw.substringBefore('#').trim()
    if (line.isEmpty() || line.startsWith("!") || line.startsWith("[")) return null
    if (line.startsWith("||")) {
      // Adblock: only plain domain rules ("||example.com^"), no paths or options.
      line = line.removePrefix("||")
      if (!line.endsWith("^")) return null
      line = line.removeSuffix("^")
    } else {
      val parts = line.split(Regex("\\s+"))
      line = if (parts.size >= 2 && parts[0] in ADDRESSES) parts[1] else parts[0]
      if (parts.size >= 2 && parts[0] !in ADDRESSES) return null
    }
    line = line.lowercase().removePrefix("*.").trimEnd('.')
    if (line in NOT_DOMAINS || !DOMAIN.matches(line)) return null
    return line
  }
}
