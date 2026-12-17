package io.github.dovecoteescapee.byedpi.services;

import android.app.Activity;
import android.content.Intent;
import android.net.VpnService;
import android.os.Bundle;

import xyz.would.discord.WouldNetworkController;

public final class VpnPermissionActivity extends Activity {
    private static final int REQ_VPN = 7711;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent prep = VpnService.prepare(this);
        if (prep == null) {
            WouldNetworkController.INSTANCE.onVpnPermissionGranted(this);
            finish();
            return;
        }
        startActivityForResult(prep, REQ_VPN);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_VPN && resultCode == RESULT_OK) {
            WouldNetworkController.INSTANCE.onVpnPermissionGranted(this);
        }
        finish();
    }
}
