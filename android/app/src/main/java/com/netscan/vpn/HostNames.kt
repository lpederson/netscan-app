package com.netscan.vpn

import java.net.InetAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * Names for addresses. First, the name an app looked up that answered with
 * the address (the app's own lookups first, then anyone's), which is known
 * the moment the connection starts. Then, in the background, the address's
 * reverse-DNS (PTR) name, which may name the hosting company or nothing.
 */
object HostNames {
  private const val MAX_NAMES = 20_000

  private fun <K, V> lru() =
    object : LinkedHashMap<K, V>(256, 0.75f, true) {
      override fun removeEldestEntry(eldest: MutableMap.MutableEntry<K, V>?) = size > MAX_NAMES
    }

  private val byApp = lru<String, String>()
  private val byAnyone = lru<String, String>()

  /** ip → its PTR name; "" when it has none. */
  private val reverse = ConcurrentHashMap<String, String>()
  private val asked = ConcurrentHashMap.newKeySet<String>()
  private val lookups =
    ThreadPoolExecutor(2, 4, 30, TimeUnit.SECONDS, LinkedBlockingQueue(500), ThreadPoolExecutor.DiscardPolicy())

  @Volatile var reverseEnabled = true

  @Synchronized
  fun recordLookup(uid: Int, name: String, addresses: List<String>) {
    for (ip in addresses) {
      if (ip == "0.0.0.0" || ip == "::") continue
      byApp["$uid/$ip"] = name
      byAnyone[ip] = name
    }
  }

  /** The name [uid] (or else anyone) looked up to get [ip]. */
  @Synchronized
  fun lookedUp(uid: Int, ip: String): String? = byApp["$uid/$ip"] ?: byAnyone[ip]

  fun ptr(ip: String): String? = reverse[ip]?.ifEmpty { null }

  /** Starts a reverse lookup of [ip] if none was made; [done] gets the name. */
  fun reverseLookup(ip: String, address: ByteArray, done: (String) -> Unit) {
    if (!reverseEnabled || !worthAsking(address) || !asked.add(ip)) return
    lookups.execute {
      val name =
        try {
          // NetScan is outside its own VPN, so this goes to the real network.
          InetAddress.getByAddress(address).hostName.lowercase().trimEnd('.')
        } catch (_: Exception) {
          ""
        }
      val found = if (name == ip || name.isEmpty() || name.contains(':')) "" else name
      reverse[ip] = found
      if (found.isNotEmpty()) done(found)
    }
  }

  /** Not for loopback, link-local or multicast addresses. */
  private fun worthAsking(address: ByteArray): Boolean {
    val a = InetAddress.getByAddress(address)
    return !(a.isLoopbackAddress || a.isLinkLocalAddress || a.isMulticastAddress || a.isAnyLocalAddress)
  }

  @Synchronized
  fun clear() {
    byApp.clear()
    byAnyone.clear()
  }
}
