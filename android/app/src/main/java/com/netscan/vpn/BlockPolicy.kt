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
  )

  data class Decision(val block: Boolean, val reason: String)

  fun isActive(now: Long): Boolean = enabled && now >= pausedUntil

  /** Null when no rule applies (the lookup goes ahead). */
  fun decide(domain: String, uid: Int, packages: List<String>, now: Long): Decision? {
    if (!isActive(now)) return null
    val name = domain.lowercase().trimEnd('.')
    var best: Rule? = null
    for (rule in rules) {
      if (!matches(rule, name, uid, packages)) continue
      val current = best
      if (
        current == null ||
          rule.priority > current.priority ||
          (rule.priority == current.priority && rule.allow && !current.allow)
      ) {
        best = rule
      }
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

  private fun matches(rule: Rule, name: String, uid: Int, packages: List<String>): Boolean {
    if (rule.uid != null && rule.uid != uid) return false
    if (rule.exceptPackages.isNotEmpty() &&
      packages.any { pkg -> rule.exceptPackages.any { pkg.startsWith(it) } }
    ) {
      return false
    }
    return rule.pattern == "*" ||
      name == rule.pattern ||
      (rule.subdomains && name.endsWith("." + rule.pattern))
  }

  companion object {
    const val LIST_PRIORITY = 900
  }
}
