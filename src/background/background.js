// Background Service Worker

let activeProxyId = null;
let activeProxyCredentials = null;

// --- Proxy Application ---

async function applyProxy(proxy) {
  return new Promise((resolve, reject) => {
    // Chrome proxy API expects specific scheme strings
    let proxyScheme = proxy.scheme;
    if (proxyScheme === 'socks4' || proxyScheme === 'socks5') {
      // Chrome uses 'socks4' and 'socks5' directly in the scheme field
      proxyScheme = proxyScheme;
    } else if (proxyScheme === 'https') {
      proxyScheme = 'https';
    } else {
      proxyScheme = 'http';
    }

    const config = {
      mode: "fixed_servers",
      rules: {
        singleProxy: {
          scheme: proxyScheme,
          host: proxy.host,
          port: proxy.port
        },
        bypassList: ["localhost", "127.0.0.1"]
      }
    };

    // Disable WebRTC to prevent IP leaks when using proxies
    chrome.privacy.network.webRTCIPHandlingPolicy.set({
      value: 'disable_non_proxied_udp'
    });

    chrome.proxy.settings.set(
      { value: config, scope: 'regular' },
      function() {
        if (chrome.runtime.lastError) {
          console.error("Proxy set error:", chrome.runtime.lastError);
          reject(chrome.runtime.lastError);
        } else {
          activeProxyId = proxy.id;
          if (proxy.username && proxy.password) {
            activeProxyCredentials = { username: proxy.username, password: proxy.password };
          } else {
            activeProxyCredentials = null;
          }
          
          chrome.storage.local.set({ activeProxy: proxy });
          chrome.action.setBadgeText({ text: 'ON' });
          chrome.action.setBadgeBackgroundColor({ color: '#137333' });
          resolve();
        }
      }
    );
  });
}

async function disconnectProxy() {
  return new Promise((resolve) => {
    // Re-enable default WebRTC behavior when disconnected
    chrome.privacy.network.webRTCIPHandlingPolicy.set({
      value: 'default'
    });

    chrome.proxy.settings.clear(
      { scope: 'regular' },
      function() {
        activeProxyId = null;
        activeProxyCredentials = null;
        chrome.storage.local.remove(['activeProxy']);
        chrome.action.setBadgeText({ text: '' });
        
        // Add a small delay to ensure Chrome has fully cleared the proxy settings
        // before we resolve and let the UI update. This helps prevent the "double click" issue.
        setTimeout(() => {
          resolve();
        }, 500);
      }
    );
  });
}

// --- Auth Handler ---

chrome.webRequest.onAuthRequired.addListener(
  function(details) {
    if (details.isProxy && activeProxyCredentials) {
      return {
        authCredentials: {
          username: activeProxyCredentials.username,
          password: activeProxyCredentials.password
        }
      };
    }
    return { cancel: false };
  },
  { urls: ["<all_urls>"] },
  ["blocking"]
);

// --- Rotation Logic ---

let rotationInterval = null;
let rotationIndex = 0;

async function startRotation() {
  chrome.storage.local.get(['proxies', 'rotationList', 'rotationInterval'], (result) => {
    const proxies = result.proxies || [];
    const rotationList = result.rotationList || [];
    const interval = result.rotationInterval || 5;
    
    // Filter live proxies that are also selected for rotation
    let liveProxies = proxies.filter(p => p.status === 'live');
    
    if (rotationList.length > 0) {
      liveProxies = liveProxies.filter(p => rotationList.includes(p.id));
    }
    
    if (liveProxies.length === 0) {
      console.error("No live proxies available for rotation.");
      return;
    }

    // Clear existing alarm if any
    chrome.alarms.clear('proxyRotation');
    
    // Set alarm based on user setting
    chrome.alarms.create('proxyRotation', { periodInMinutes: interval });
    
    // Apply first proxy immediately
    rotationIndex = 0;
    applyProxy(liveProxies[rotationIndex]);
    
    chrome.storage.local.set({ isRotating: true });
    chrome.action.setBadgeText({ text: 'ROT' });
    chrome.action.setBadgeBackgroundColor({ color: '#1a73e8' });
  });
}

async function stopRotation(disconnect = true) {
  chrome.alarms.clear('proxyRotation');
  chrome.storage.local.set({ isRotating: false });
  if (disconnect) {
    await disconnectProxy();
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'proxyRotation') {
    chrome.storage.local.get(['proxies', 'isRotating', 'rotationList'], (result) => {
      if (!result.isRotating) return;
      
      const proxies = result.proxies || [];
      const rotationList = result.rotationList || [];
      
      let liveProxies = proxies.filter(p => p.status === 'live');
      if (rotationList.length > 0) {
        liveProxies = liveProxies.filter(p => rotationList.includes(p.id));
      }
      
      if (liveProxies.length === 0) {
        stopRotation();
        return;
      }
      
      rotationIndex = (rotationIndex + 1) % liveProxies.length;
      applyProxy(liveProxies[rotationIndex]);
    });
  }
});

// --- Message Listener ---

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'applyProxy') {
    applyProxy(request.proxy)
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // Keep channel open for async response
  }
  
  if (request.action === 'disconnectProxy') {
    // Stop rotation first, then disconnect
    stopRotation(false).then(() => {
      disconnectProxy().then(() => {
        sendResponse({ success: true });
      });
    });
    return true;
  }

  if (request.action === 'startChecker') {
    startBulkCheck().then(() => sendResponse({ success: true }));
    return true;
  }
  
  if (request.action === 'stopChecker') {
    stopBulkCheck();
    // We don't send checkComplete here anymore.
    // The startBulkCheck loop will naturally exit because isChecking is false,
    // and it will send checkComplete after it finishes cleaning up the proxy settings.
    sendResponse({ success: true });
    return true;
  }
  
  if (request.action === 'startRotation') {
    startRotation().then(() => sendResponse({ success: true }));
    return true;
  }
  
  if (request.action === 'stopRotation') {
    stopRotation(request.disconnect !== false).then(() => sendResponse({ success: true }));
    return true;
  }
});

// --- Bulk Checker (Advanced PAC Script Implementation) ---

let isChecking = false;
let checkProxy = null;

async function setPacScriptForCheck(testProxy, currentActiveProxy) {
  return new Promise((resolve, reject) => {
    // Format the test proxy string for PAC
    let testProxyStr = '';
    if (testProxy.scheme === 'socks5') testProxyStr = `SOCKS5 ${testProxy.host}:${testProxy.port}; SOCKS ${testProxy.host}:${testProxy.port}`;
    else if (testProxy.scheme === 'socks4') testProxyStr = `SOCKS ${testProxy.host}:${testProxy.port}`;
    else if (testProxy.scheme === 'https') testProxyStr = `HTTPS ${testProxy.host}:${testProxy.port}`;
    else testProxyStr = `PROXY ${testProxy.host}:${testProxy.port}`;

    // Format the active proxy string for PAC (fallback for normal browsing)
    let fallbackStr = 'DIRECT';
    if (currentActiveProxy) {
      if (currentActiveProxy.scheme === 'socks5') fallbackStr = `SOCKS5 ${currentActiveProxy.host}:${currentActiveProxy.port}; SOCKS ${currentActiveProxy.host}:${currentActiveProxy.port}`;
      else if (currentActiveProxy.scheme === 'socks4') fallbackStr = `SOCKS ${currentActiveProxy.host}:${currentActiveProxy.port}`;
      else if (currentActiveProxy.scheme === 'https') fallbackStr = `HTTPS ${currentActiveProxy.host}:${currentActiveProxy.port}`;
      else fallbackStr = `PROXY ${currentActiveProxy.host}:${currentActiveProxy.port}`;
    }

    // PAC Script: Route ONLY httpbin.org to the test proxy. Everything else goes to the active proxy (or DIRECT).
    const pacScript = `
      function FindProxyForURL(url, host) {
        if (host === 'httpbin.org') {
          return "${testProxyStr}";
        }
        return "${fallbackStr}";
      }
    `;

    const config = {
      mode: "pac_script",
      pacScript: {
        data: pacScript
      }
    };

    chrome.proxy.settings.set(
      { value: config, scope: 'regular' },
      function() {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError);
        } else {
          resolve();
        }
      }
    );
  });
}

async function startBulkCheck() {
  if (isChecking) return;
  isChecking = true;

  chrome.storage.local.get(['proxies', 'activeProxy'], async (result) => {
    const proxies = result.proxies || [];
    activeProxy = result.activeProxy || null; // Ensure we have the latest active proxy
    
    for (let i = 0; i < proxies.length; i++) {
      if (!isChecking) break; // Allow stopping the check

      checkProxy = proxies[i];
      
      try {
        // 1. Apply PAC script to route ONLY httpbin.org to the test proxy
        // This prevents the checker from disrupting the user's normal browsing!
        await setPacScriptForCheck(checkProxy, activeProxy);
        
        // Give the browser a tiny moment to apply the settings
        await new Promise(r => setTimeout(r, 100));

        const startTime = Date.now();
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout

        // 2. Fetch a reliable endpoint to check connectivity and get IP
        // We add a random query parameter to bypass any aggressive caching
        const response = await fetch(`https://httpbin.org/ip?_t=${Date.now()}`, { 
          signal: controller.signal,
          cache: 'no-store' // Prevent caching
        });
        
        clearTimeout(timeoutId);

        if (response.ok) {
          const data = await response.json();
          checkProxy.status = 'live';
          checkProxy.latencyMs = Date.now() - startTime;
          checkProxy.exitIp = data.origin ? data.origin.split(',')[0].trim() : null;
          
          // 3. Fetch country info based on the exit IP
          if (checkProxy.exitIp) {
            try {
              const geoResponse = await fetch(`http://ip-api.com/json/${checkProxy.exitIp}?fields=countryCode,regionName,city`);
              if (geoResponse.ok) {
                const geoData = await geoResponse.json();
                checkProxy.countryCode = geoData.countryCode;
                checkProxy.regionName = geoData.regionName;
                checkProxy.city = geoData.city;
              }
            } catch (geoError) {
              console.error("Failed to fetch geo info:", geoError);
            }
          }
        } else {
          throw new Error(`HTTP Error: ${response.status}`);
        }

      } catch (error) {
        if (error.name === 'AbortError') {
          checkProxy.status = 'timeout';
        } else if (error.message.includes('Failed to fetch') || error.message.includes('NetworkError')) {
           checkProxy.status = 'dead';
        } else {
           checkProxy.status = 'error';
           checkProxy.errorMessage = error.message;
        }
        checkProxy.latencyMs = null;
        checkProxy.exitIp = null;
      }
      
      checkProxy.lastCheckedAt = new Date().toISOString();
      
      // Update storage incrementally
      proxies[i] = checkProxy;
      await new Promise(r => chrome.storage.local.set({ proxies }, r));
      
      // Notify UI
      chrome.runtime.sendMessage({ action: 'checkProgress', index: i + 1, total: proxies.length, proxy: checkProxy });
    }
    
    // Restore original settings
    isChecking = false;
    checkProxy = null;
    
    if (activeProxy) {
       await applyProxy(activeProxy);
    } else {
       await disconnectProxy();
    }
    
    chrome.runtime.sendMessage({ action: 'checkComplete' });
  });
}

function stopBulkCheck() {
  isChecking = false;
}

// --- Initialization ---
chrome.storage.local.get(['activeProxy', 'isRotating'], (result) => {
  if (result.activeProxy) {
    activeProxy = result.activeProxy;
    // We don't automatically apply it on startup unless it was rotating
    // or we want to persist the connection across browser restarts.
    // For now, let's just restore the state variables.
    // If we want to auto-connect on browser start, we would call applyProxy here.
    // But to prevent "tiba-tiba nyala" (suddenly turning on), we'll only apply if it was rotating.
    if (result.isRotating) {
      startRotation();
    }
  }
});