package xyz.would.discord

/**
 * Built-in ByeDPI (ciadpi / libbyedpi.so v1.2.0) DPI bypass strategies for Russian ISPs
 * plus a safe tokenizer for optional user-supplied custom arguments.
 *
 * All strategies cover TCP (REST, Gateway, CDN, Media) and UDP fake packets for voice calls
 * when running inside [io.github.dovecoteescapee.byedpi.services.WouldVpnService].
 */
object WouldBypassStrategies {
    data class Strategy(
        val id: String,
        val title: String,
        val subtitle: String,
        val args: List<String>,
    )

    val DEFAULT_STRATEGY_ID = "auto_balanced"

    val ALL: List<Strategy> = listOf(
        Strategy(
            id = "auto_balanced",
            title = "Авто (Сбалансированный)",
            subtitle = "Split + Disorder + TLS-Rec + HTTP modify + UDP fake",
            args = listOf("--split", "1", "--disorder", "3+s", "--mod-http=h,d", "--auto=torst", "--tlsrec", "1+s", "--udp-fake", "3"),
        ),
        Strategy(
            id = "alt_disorder_fake",
            title = "Фейк + Disorder (Ростелеком / Дом.ру)",
            subtitle = "Fake TTL 8 + Disorder + Split + TLS-Rec",
            args = listOf("--fake", "-1", "--ttl", "8", "--disorder", "1", "--split", "1", "--tlsrec", "1+s", "--auto=torst", "--udp-fake", "3"),
        ),
        Strategy(
            id = "mobile_oob",
            title = "OOB + Split (МТС / Билайн / МегаФон / Т2)",
            subtitle = "Out-of-band байт + Split + TLS-Rec + усиленный UDP fake",
            args = listOf("--oob", "1", "--split", "1", "--tlsrec", "1+s", "--auto=torst", "--udp-fake", "5"),
        ),
        Strategy(
            id = "ttl_aggressive",
            title = "Агрессивный Fake TTL 4 (жёсткий ТСПУ)",
            subtitle = "Fake TTL 4 + HTTP modify + Disorder + Drop-SACK",
            args = listOf("--fake", "-1", "--ttl", "4", "--mod-http=h,d", "--tlsrec", "1+s", "--disorder", "1", "--udp-fake", "5", "--drop-sack"),
        ),
        Strategy(
            id = "tlsrec_only",
            title = "Мягкий TLS-Rec + Split (без фейков)",
            subtitle = "Безопасный режим без TTL-фейков для капризных роутеров",
            args = listOf("--split", "1", "--split", "2+s", "--tlsrec", "1+s", "--udp-fake", "2"),
        ),
        Strategy(
            id = "fake_md5sig",
            title = "Fake + MD5sig (региональные провайдеры)",
            subtitle = "Фейковые пакеты с TCP MD5sig + Disorder",
            args = listOf("--fake", "-1", "--md5sig", "--disorder", "1", "--tlsrec", "1+s", "--auto=torst", "--udp-fake", "3"),
        ),
        Strategy(
            id = "disorder_sni",
            title = "Disorder SNI (резервный TCP)",
            subtitle = "Сдвиг Disorder/Split прямо по SNI + Auto Torst",
            args = listOf("--disorder", "1+s", "--split", "1+s", "--auto=torst", "--udp-fake", "3"),
        ),
        Strategy(
            id = "legacy_default",
            title = "Классический Would (старый набор)",
            subtitle = "Split 1 + Disorder 1 + TLS-Rec 1+s + Drop-SACK",
            args = listOf("--split", "1", "--disorder", "1", "--tlsrec", "1+s", "--udp-fake", "3", "--drop-sack", "--auto=torst"),
        ),
        Strategy(
            id = "custom",
            title = "Свои аргументы ByeDPI",
            subtitle = "Ручной ввод флагов ciadpi (без --ip, --port, --protect-path)",
            args = emptyList(),
        ),
    )

    private val FORBIDDEN_FLAGS = setOf(
        "--ip", "-i",
        "--port", "-p",
        "--protect-path",
        "--pidfile",
        "--daemon", "-D",
        "--help", "-h",
        "--version", "-V",
        "--unix",
        "--transparent",
    )

    private const val MAX_CUSTOM_LEN = 512
    private const val MAX_CUSTOM_TOKENS = 32

    fun byId(id: String?): Strategy =
        ALL.firstOrNull { it.id == id } ?: ALL.first()

    /**
     * Parses user-supplied ByeDPI CLI arguments safely:
     * - rejects control chars and excessive lengths/token counts
     * - blocks flags that override bind address, port, daemonization, or protect socket
     */
    fun tokenizeCustomArgs(raw: String?): List<String> {
        val clean = raw.orEmpty()
            .replace(Regex("[\\u0000-\\u001F\\u007F]"), " ")
            .trim()
            .take(MAX_CUSTOM_LEN)
        if (clean.isEmpty()) return emptyList()

        val rawTokens = clean.split(Regex("\\s+")).filter { it.isNotEmpty() }
        val result = ArrayList<String>(rawTokens.size.coerceAtMost(MAX_CUSTOM_TOKENS))
        var skipNext = false
        for (token in rawTokens) {
            if (result.size >= MAX_CUSTOM_TOKENS) break
            if (skipNext) {
                skipNext = false
                continue
            }
            val eqIdx = token.indexOf('=')
            val flagName = if (eqIdx > 0) token.substring(0, eqIdx) else token
            if (flagName in FORBIDDEN_FLAGS) {
                // Skip standalone value for flags that take a separate argument
                if (eqIdx < 0 && flagName !in setOf("--daemon", "-D", "--help", "-h", "--version", "-V", "--transparent")) {
                    skipNext = true
                }
                continue
            }
            result.add(token)
        }
        return result
    }

    fun resolveArgs(strategyId: String?, customRaw: String?): List<String> {
        val strategy = byId(strategyId)
        if (strategy.id == "custom") {
            val custom = tokenizeCustomArgs(customRaw)
            return if (custom.isNotEmpty()) custom else ALL.first().args
        }
        return strategy.args
    }
}
