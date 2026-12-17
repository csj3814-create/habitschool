package com.habitschool.app

import android.app.Activity
import android.os.Bundle
import com.habitschool.app.health.MeditationWatchStore
import com.habitschool.app.health.MeditationWatchWindow

class NativeEntryActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val data = intent?.data
        val source = data?.getQueryParameter("source")
            ?.takeUnless { it.isNullOrBlank() }
            ?: "android-web-sync"
        val returnToUri = data?.getQueryParameter("returnTo")
            ?.takeUnless { it.isBlank() }
            ?.let { raw ->
                runCatching { android.net.Uri.parse(raw) }.getOrNull()
            }
            ?.takeIf { uri ->
                uri.scheme == "https" && uri.host == android.net.Uri.parse(AppRoutes.WEB_ORIGIN).host
            }

        when {
            data?.scheme == "habitschool" &&
                data.host == "health-connect" &&
                data.path == "/sync" -> {
                startActivity(
                    HealthConnectPermissionActivity.createSyncIntent(
                        context = this,
                        source = source,
                        openAfterSync = returnToUri ?: AppRoutes.exerciseUri(source),
                        autoStart = true
                    )
                )
            }

            data?.scheme == "habitschool" &&
                data.host == "health-connect" &&
                data.path == "/body" -> {
                startActivity(
                    HealthConnectBodyActivity.createIntent(
                        context = this,
                        source = source,
                        returnTo = returnToUri ?: AppRoutes.profileUri(source)
                    )
                )
            }

            data?.scheme == "habitschool" &&
                data.host == "health-connect" &&
                data.path == "/meditation-hr" -> {
                startActivity(
                    HealthConnectMeditationHrActivity.createIntent(
                        context = this,
                        source = source,
                        returnTo = returnToUri ?: AppRoutes.sleepUri(source),
                        startEpochMillis = data.getQueryParameter("start")?.toLongOrNull() ?: 0L,
                        endEpochMillis = data.getQueryParameter("end")?.toLongOrNull() ?: 0L,
                        forKey = data.getQueryParameter("for")?.takeUnless { it.isBlank() }?.take(40)
                    )
                )
            }

            // 명상 「시작」(1.0.21). 시각만 적고 끝낸다 — 다른 화면을 열지 않아 아래의 웹 화면이 그대로 이어진다.
            data?.scheme == "habitschool" &&
                data.host == "health-connect" &&
                data.path == "/meditation-watch" -> {
                // 시각 없이 부르면 「중단」을 누른 것이다. 마치지 않은 명상의 심박은 읽지 않는다.
                if (data.getQueryParameter("for").isNullOrBlank()) MeditationWatchStore(this).clear()
                MeditationWatchWindow(
                    startMillis = data.getQueryParameter("start")?.toLongOrNull() ?: 0L,
                    endMillis = data.getQueryParameter("end")?.toLongOrNull() ?: 0L,
                    forKey = data.getQueryParameter("for").orEmpty().take(40)
                )
                    .takeIf { it.isJustStarted(System.currentTimeMillis()) }
                    ?.let { MeditationWatchStore(this).remember(it) }
            }

            // 앱이 뒤에 떠 있으면 아이콘을 눌러도 런처가 돌지 않아 새로 읽지 못한다(2026-12-17 에뮬레이터).
            // 오래 비웠다 돌아와 어차피 새로 고칠 때, 웹이 이 길로 런처를 거쳐 다시 연다(1.0.21).
            data?.scheme == "habitschool" &&
                data.host == "health-connect" &&
                data.path == "/reopen" -> {
                startActivity(AppRoutes.twaIntent(this, returnToUri ?: AppRoutes.homeUri(source)))
            }

            data?.scheme == "habitschool" &&
                data.host == "review" &&
                data.path == "/request" -> {
                startActivity(android.content.Intent(this, ReviewActivity::class.java))
            }

            else -> {
                startActivity(AppRoutes.twaIntent(this, AppRoutes.homeUri(source)))
            }
        }

        finish()
    }
}
