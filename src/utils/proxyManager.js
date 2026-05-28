// Proxy Parser and Storage Logic

function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function parseProxyLine(line) {
  line = line.trim();
  if (!line) return null;

  // Basic regex for ip:port:user:pass or scheme://user:pass@ip:port
  // This is a simplified version for MVP
  
  let scheme = 'http';
  let host = '';
  let port = 80;
  let username = null;
  let password = null;

  // Check for scheme
  const schemeMatch = line.match(/^(http|https|socks4|socks5):\/\/(.*)/i);
  if (schemeMatch) {
    scheme = schemeMatch[1].toLowerCase();
    line = schemeMatch[2];
  }

  // Check for auth in URL format (user:pass@host:port)
  const authUrlMatch = line.match(/^(.*):(.*)@(.*)/);
  if (authUrlMatch) {
    username = authUrlMatch[1];
    password = authUrlMatch[2];
    line = authUrlMatch[3];
  }

  // Split remaining by colon
  const parts = line.split(':');
  
  if (parts.length === 2) {
    host = parts[0];
    port = parseInt(parts[1], 10);
  } else if (parts.length === 4 && !username) {
    // ip:port:user:pass format
    host = parts[0];
    port = parseInt(parts[1], 10);
    username = parts[2];
    password = parts[3];
  } else {
    return { valid: false, original: line, reason: 'Invalid format' };
  }

  if (isNaN(port) || port <= 0 || port > 65535) {
    return { valid: false, original: line, reason: 'Invalid port' };
  }

  if (!host) {
    return { valid: false, original: line, reason: 'Missing host' };
  }

  return {
    valid: true,
    proxy: {
      id: generateUUID(),
      scheme: scheme,
      host: host,
      port: port,
      username: username,
      password: password, // In a real app, encrypt this
      sourceFormat: line,
      status: 'untested',
      latencyMs: null,
      createdAt: new Date().toISOString()
    }
  };
}

async function saveProxies(proxies) {
  return new Promise((resolve) => {
    chrome.storage.local.get(['proxies'], (result) => {
      const existing = result.proxies || [];
      const updated = [...existing, ...proxies];
      chrome.storage.local.set({ proxies: updated }, resolve);
    });
  });
}

async function getProxies() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['proxies'], (result) => {
      resolve(result.proxies || []);
    });
  });
}

async function updateProxyStatus(id, status, latencyMs = null) {
  const proxies = await getProxies();
  const index = proxies.findIndex(p => p.id === id);
  if (index !== -1) {
    proxies[index].status = status;
    proxies[index].latencyMs = latencyMs;
    proxies[index].lastCheckedAt = new Date().toISOString();
    await new Promise(resolve => chrome.storage.local.set({ proxies }, resolve));
  }
}

async function clearAllProxies() {
  return new Promise(resolve => chrome.storage.local.remove(['proxies'], resolve));
}

// Export for use in other scripts if needed (using ES modules in a real build step, but global here for simplicity)
window.ProxyManager = {
  parseProxyLine,
  saveProxies,
  getProxies,
  updateProxyStatus,
  clearAllProxies
};