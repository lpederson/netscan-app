package com.netscan

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class NetScanPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == NetScanModule.NAME) NetScanModule(reactContext) else null

  override fun getReactModuleInfoProvider() =
    ReactModuleInfoProvider {
      mapOf(
        NetScanModule.NAME to
          ReactModuleInfo(
            name = NetScanModule.NAME,
            className = NetScanModule.NAME,
            canOverrideExistingModule = false,
            needsEagerInit = false,
            isCxxModule = false,
            isTurboModule = true,
          ),
      )
    }
}
