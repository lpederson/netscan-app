package com.netscan.vpn

/**
 * Decides whether a lookup is blocked. Built from the rules the app compiles
 * from the user's blocking settings (src/blocking/compile.ts) plus the
 * domains of the enabled blocklists. src/blocking/decide.ts is the same logic
 * in TypeScript, for explaining decisions on screen; both are checked
 * against shared/block-policy-cases.json.
 *
 * Every rule that matches competes on priority. The highest wins; on a tie,
 * allowing beats blocking. Blocklists count as a blocking rule of priority
 * [LIST_PRIORITY].
 */
class BlockPolicy(
  val enabled: Boolean = false,
  /** Blocking is paused until this time (ms since the epoch). */
  val pausedUntil: Long = 0,
  /** Answer blocked lookups with 0.0.0.0 / :: instead of "no such domain". */
  val nullAddress: Boolean = false,
  /** Also block names that turn out to be aliases (CNAMEs) of blocked ones. */
  val uncloak: Boolean = false,
  val rules: List<Rule> = emptyList(),
  /** Blocklist name → its domains (each also blocks its subdomains). */
  val lists: Map<String, Set<String>> = emptyMap(),
) {
  data class Rule(
    /** A domain, or "*" for every domain. */
    val pattern: String,
    /** Also match subdomains of [pattern]. */
    val subdomains: Boolean,
    val allow: Boolean,
    /** Only for this app; null for all apps. */
    val uid: Int?,
    /** Not for apps whose package name starts with one of these. */
    val exceptPackages: List<String>,
    val priority: Int,
    /** Shown to the user: why the lookup was blocked or allowed. */
    val reason: String,
    /** Matches unusually long names ([isLongName]) instead of [pattern]. */
    val longName: Boolean = false,
    /** A long-name rule never matches these domains or their subdomains. */
    val exceptDomains: List<String> = emptyList(),
  ) {
    /** Set when [pattern] is an address or network ("1.2.3.4", "2001:db8::/32"). */
    val network: Cidr? = Cidr.parse(pattern)
  }

  data class Decision(val block: Boolean, val reason: String)

  fun isActive(now: Long): Boolean = enabled && now >= pausedUntil

  /**
   * For a connection to [ip]: rules for the address or its network, rules
   * for every connection ("*"), and rules for the names it goes by.
   * [sureNames] (the name the app sent in the connection itself) count
   * fully; [hintNames] (names whose lookups gave this address, which may be
   * shared by many sites) can only allow, never block.
   */
  fun decideConnection(
    ip: String,
    sureNames: List<String>,
    hintNames: List<String>,
    uid: Int,
    packages: List<String>,
    now: Long,
  ): Decision? {
    if (!isActive(now)) return null
    val address = Cidr.parse(ip)?.address
    val sure = sureNames.map { it.lowercase().trimEnd('.') }
    val hints = hintNames.map { it.lowercase().trimEnd('.') }
    var best: Rule? = null
    for (rule in rules) {
      if (!appliesTo(rule, uid, packages)) continue
      val network = rule.network
      val hit =
        when {
          rule.pattern == "*" -> true
          network != null -> address != null && network.contains(address)
          else -> sure.any { nameMatches(rule, it) } || (rule.allow && hints.any { nameMatches(rule, it) })
        }
      if (hit) best = better(best, rule)
    }
    val current = best
    if (current == null || current.priority < LIST_PRIORITY) {
      for (name in sure) listContaining(name)?.let { return Decision(true, "Blocklist: $it") }
    }
    return current?.let { Decision(!it.allow, it.reason) }
  }

  private fun better(best: Rule?, rule: Rule): Rule =
    if (
      best == null ||
        rule.priority > best.priority ||
        (rule.priority == best.priority && rule.allow && !best.allow)
    ) rule else best

  /** Null when no rule applies (the lookup goes ahead). */
  fun decide(domain: String, uid: Int, packages: List<String>, now: Long): Decision? {
    if (!isActive(now)) return null
    val name = domain.lowercase().trimEnd('.')
    var best: Rule? = null
    for (rule in rules) {
      if (!appliesTo(rule, uid, packages)) continue
      if (rule.pattern == "*" || nameMatches(rule, name)) best = better(best, rule)
    }
    val current = best
    if (current == null || current.priority < LIST_PRIORITY) {
      listContaining(name)?.let { return Decision(true, "Blocklist: $it") }
    }
    return current?.let { Decision(!it.allow, it.reason) }
  }

  private fun listContaining(name: String): String? {
    if (lists.isEmpty()) return null
    var suffix = name
    while (true) {
      for ((list, domains) in lists) {
        if (suffix in domains) return list
      }
      val dot = suffix.indexOf('.')
      if (dot < 0) return null
      suffix = suffix.substring(dot + 1)
    }
  }

  private fun appliesTo(rule: Rule, uid: Int, packages: List<String>): Boolean {
    if (rule.uid != null && rule.uid != uid) return false
    return rule.exceptPackages.isEmpty() ||
      packages.none { pkg -> rule.exceptPackages.any { pkg.startsWith(it) } }
  }

  /** A domain rule for [name] (an address rule never matches a name). */
  private fun nameMatches(rule: Rule, name: String): Boolean =
    if (rule.longName) {
      isLongName(name) && rule.exceptDomains.none { name == it || name.endsWith(".$it") }
    } else rule.network == null &&
      rule.pattern != "*" &&
      (name == rule.pattern || (rule.subdomains && name.endsWith("." + rule.pattern)))

  companion object {
    const val LIST_PRIORITY = 900
    /** As in src/analysis/rules.ts: a label or a name this long can carry hidden data. */
    const val LONG_LABEL = 50
    const val LONG_NAME = 140

    /** Whether [name] is long enough to smuggle data in (DNS tunnelling). */
    fun isLongName(name: String): Boolean =
      name.length >= LONG_NAME || name.split('.').any { it.length >= LONG_LABEL }
  }
}
