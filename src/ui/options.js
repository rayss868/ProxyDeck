// We need to include proxyManager logic here since we can't easily use ES modules in standard extension pages without a bundler for this simple setup.
// In a real app, we'd use a bundler or background page messaging.
// For simplicity, we'll duplicate the necessary logic or rely on background messaging.
// Let's use background messaging for storage to keep it clean.

document.addEventListener('DOMContentLoaded', () => {
  // Navigation
  const navItems = document.querySelectorAll('.nav-item');
  const pages = document.querySelectorAll('.page');

  navItems.forEach(item => {
    item.addEventListener('click', () => {
      navItems.forEach(nav => nav.classList.remove('active'));
      pages.forEach(page => page.classList.remove('active'));
      
      item.classList.add('active');
      document.getElementById(item.dataset.target).classList.add('active');
      
      if (item.dataset.target === 'page-list') {
        renderProxyList();
      } else if (item.dataset.target === 'page-rotation') {
        renderRotationSettings();
      }
    });
  });

  // Import Logic
  const parseBtn = document.getElementById('parseBtn');
  const parseAndCheckBtn = document.getElementById('parseAndCheckBtn');
  const importTextarea = document.getElementById('importTextarea');
  const importResult = document.getElementById('importResult');
  const importCount = document.getElementById('importCount');
  const invalidCount = document.getElementById('invalidCount');

  // Simple UUID generator for options page
  function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  function parseProxyLine(line) {
    line = line.trim();
    if (!line) return null;
    
    let scheme = 'http';
    let host = '';
    let port = 80;
    let username = null;
    let password = null;

    const schemeMatch = line.match(/^(http|https|socks4|socks5):\/\/(.*)/i);
    if (schemeMatch) {
      scheme = schemeMatch[1].toLowerCase();
      line = schemeMatch[2];
    }

    const authUrlMatch = line.match(/^(.*):(.*)@(.*)/);
    if (authUrlMatch) {
      username = authUrlMatch[1];
      password = authUrlMatch[2];
      line = authUrlMatch[3];
    }

    const parts = line.split(':');
    
    if (parts.length === 2) {
      host = parts[0];
      port = parseInt(parts[1], 10);
    } else if (parts.length === 4 && !username) {
      host = parts[0];
      port = parseInt(parts[1], 10);
      username = parts[2];
      password = parts[3];
    } else {
      return { valid: false, original: line };
    }

    if (isNaN(port) || port <= 0 || port > 65535 || !host) {
      return { valid: false, original: line };
    }

    return {
      valid: true,
      proxy: {
        id: generateUUID(),
        scheme: scheme,
        host: host,
        port: port,
        username: username,
        password: password,
        sourceFormat: line,
        status: 'untested',
        latencyMs: null,
        createdAt: new Date().toISOString()
      }
    };
  }
  function handleImport(startCheckAfter = false) {
    const text = importTextarea.value;
    const lines = text.split('\n');
    const validProxies = [];
    let invalid = 0;

    lines.forEach(line => {
      const result = parseProxyLine(line);
      if (result) {
        if (result.valid) {
          validProxies.push(result.proxy);
        } else {
          invalid++;
        }
      }
    });

    chrome.storage.local.get(['proxies'], (result) => {
      const existing = result.proxies || [];
      const updated = [...existing, ...validProxies];
      chrome.storage.local.set({ proxies: updated }, () => {
        importCount.textContent = validProxies.length;
        invalidCount.textContent = invalid;
        importResult.style.display = 'block';
        importTextarea.value = '';
        
        if (startCheckAfter) {
          // Switch to checker tab and start check
          navItems.forEach(nav => nav.classList.remove('active'));
          pages.forEach(page => page.classList.remove('active'));
          
          const checkerNav = document.querySelector('.nav-item[data-target="page-checker"]');
          if (checkerNav) checkerNav.classList.add('active');
          document.getElementById('page-checker').classList.add('active');
          
          startCheckBtn.style.display = 'none';
          stopCheckBtn.style.display = 'inline-block';
          chrome.runtime.sendMessage({ action: 'startChecker' });
        }
      });
    });
  }

  parseBtn.addEventListener('click', () => handleImport(false));
  if (parseAndCheckBtn) {
    parseAndCheckBtn.addEventListener('click', () => handleImport(true));
  }

  // List Logic
  const proxyFilter = document.getElementById('proxyFilter');
  const proxySearch = document.getElementById('proxySearch');
  
  if (proxyFilter) {
    proxyFilter.addEventListener('change', () => {
      renderProxyList();
    });
  }
  
  if (proxySearch) {
    proxySearch.addEventListener('input', () => {
      renderProxyList();
    });
  }

  function renderProxyList() {
    const container = document.getElementById('proxyListContainer');
    container.innerHTML = '';
    const filterValue = proxyFilter ? proxyFilter.value : 'all';
    const searchValue = proxySearch ? proxySearch.value.toLowerCase() : '';

    chrome.storage.local.get(['proxies'], (result) => {
      let proxies = result.proxies || [];
      
      if (filterValue !== 'all') {
        proxies = proxies.filter(p => p.status === filterValue);
      }
      
      if (searchValue) {
        proxies = proxies.filter(p => {
          const searchString = `${p.host}:${p.port} ${p.countryCode || ''} ${p.city || ''} ${p.regionName || ''}`.toLowerCase();
          return searchString.includes(searchValue);
        });
      }

      // Group proxies by country
      const groupedProxies = {};
      proxies.forEach(proxy => {
        const country = proxy.countryCode || 'Unknown';
        if (!groupedProxies[country]) {
          groupedProxies[country] = [];
        }
        groupedProxies[country].push(proxy);
      });

      if (Object.keys(groupedProxies).length === 0) {
        container.innerHTML = '<div class="card" style="text-align: center; padding: 40px; color: var(--text-muted);">No proxies found.</div>';
        return;
      }

      for (const [country, countryProxies] of Object.entries(groupedProxies)) {
        const groupCard = document.createElement('div');
        groupCard.className = 'country-group';

        const header = document.createElement('div');
        header.className = 'country-header';
        
        let flagUrl = '';
        if (country !== 'Unknown') {
          flagUrl = `https://flagcdn.com/24x18/${country.toLowerCase()}.png`;
        }

        header.innerHTML = `
          <div style="display: flex; align-items: center; gap: 12px;">
            ${flagUrl ? `<img src="${flagUrl}" alt="${country}" style="border-radius: 2px; box-shadow: 0 0 0 1px rgba(0,0,0,0.1);">` : '<div style="width: 24px; height: 18px; background: #e5e7eb; border-radius: 2px;"></div>'}
            <h2 style="margin: 0; font-size: 16px; font-weight: 700; color: var(--text-main);">${country === 'Unknown' ? 'Unknown Location' : country}</h2>
            <span style="background: #f3f4f6; color: #4b5563; padding: 2px 8px; border-radius: 12px; font-size: 12px; font-weight: 600; border: 1px solid #e5e7eb;">${countryProxies.length}</span>
          </div>
          <svg class="group-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="transition: transform 0.2s;"><polyline points="6 9 12 15 18 9"></polyline></svg>
        `;
        groupCard.appendChild(header);

        const tableContainer = document.createElement('div');
        tableContainer.className = 'country-table-container';
        
        // Expand ONLY if searching
        if (searchValue !== '') {
          tableContainer.classList.add('expanded');
          header.classList.add('expanded');
          header.querySelector('.group-icon').style.transform = 'rotate(180deg)';
        }

        header.addEventListener('click', () => {
          const isExpanded = tableContainer.classList.contains('expanded');
          if (isExpanded) {
            tableContainer.classList.remove('expanded');
            header.classList.remove('expanded');
            header.querySelector('.group-icon').style.transform = 'rotate(0deg)';
          } else {
            tableContainer.classList.add('expanded');
            header.classList.add('expanded');
            header.querySelector('.group-icon').style.transform = 'rotate(180deg)';
          }
        });

        const table = document.createElement('table');
        table.innerHTML = `
          <thead>
            <tr>
              <th>Protocol</th>
              <th>Host:Port</th>
              <th>Region/City</th>
              <th>Status</th>
              <th>Latency</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody></tbody>
        `;
        const tbody = table.querySelector('tbody');

        countryProxies.forEach(proxy => {
          const tr = document.createElement('tr');
          
          let statusClass = '';
          if (proxy.status === 'live') statusClass = 'status-live';
          if (proxy.status === 'dead') statusClass = 'status-dead';
          
          let locationStr = '-';
          if (proxy.city || proxy.regionName) {
            locationStr = [proxy.city, proxy.regionName].filter(Boolean).join(', ');
          }

          tr.innerHTML = `
            <td>${proxy.scheme.toUpperCase()}</td>
            <td style="font-family: monospace;">${proxy.host}:${proxy.port}</td>
            <td>${locationStr}</td>
            <td><span class="status-badge ${statusClass}">${proxy.status}</span></td>
            <td>${proxy.latencyMs ? proxy.latencyMs + 'ms' : '-'}</td>
            <td>
              <button class="btn btn-outline btn-small apply-btn" data-id="${proxy.id}">Apply</button>
              <button class="btn btn-danger btn-small delete-btn" data-id="${proxy.id}">Delete</button>
            </td>
          `;
          tbody.appendChild(tr);
        });

        tableContainer.appendChild(table);
        groupCard.appendChild(tableContainer);
        container.appendChild(groupCard);
      }

      // Attach event listeners to new buttons
      document.querySelectorAll('.apply-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const id = e.target.dataset.id;
          chrome.storage.local.get(['proxies'], (res) => {
            const proxy = (res.proxies || []).find(p => p.id === id);
            if (proxy) {
              chrome.runtime.sendMessage({ action: 'applyProxy', proxy: proxy }, (response) => {
                if (response && response.success) {
                  alert('Proxy applied successfully!');
                } else {
                  alert('Failed to apply proxy: ' + (response ? response.error : 'Unknown error'));
                }
              });
            }
          });
        });
      });

      document.querySelectorAll('.delete-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const id = e.target.dataset.id;
          chrome.storage.local.get(['proxies'], (res) => {
            const updatedProxies = (res.proxies || []).filter(p => p.id !== id);
            chrome.storage.local.set({ proxies: updatedProxies }, () => {
              renderProxyList();
            });
          });
        });
      });
    });
  }

  // Export Logic
  const exportBtn = document.getElementById('exportBtn');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      const filterValue = proxyFilter ? proxyFilter.value : 'all';
      chrome.storage.local.get(['proxies'], (result) => {
        let proxies = result.proxies || [];
        if (filterValue !== 'all') {
          proxies = proxies.filter(p => p.status === filterValue);
        }
        
        if (proxies.length === 0) {
          alert('No proxies to export for the selected filter.');
          return;
        }

        let exportText = '';
        proxies.forEach(p => {
          // Format: scheme://username:password@host:port or scheme://host:port
          let line = `${p.scheme}://`;
          if (p.username && p.password) {
            line += `${p.username}:${p.password}@`;
          }
          line += `${p.host}:${p.port}`;
          exportText += line + '\n';
        });

        const blob = new Blob([exportText], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `proxies_${filterValue}_${new Date().toISOString().split('T')[0]}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      });
    });
  }

  // Delete All Logic
  const deleteAllBtn = document.getElementById('deleteAllBtn');
  if (deleteAllBtn) {
    deleteAllBtn.addEventListener('click', () => {
      if (confirm('Are you sure you want to delete ALL proxies from the list?')) {
        chrome.storage.local.set({ proxies: [] }, () => {
          renderProxyList();
        });
      }
    });
  }

  // Checker Logic
  const startCheckBtn = document.getElementById('startCheckBtn');
  const stopCheckBtn = document.getElementById('stopCheckBtn');
  const checkProgress = document.getElementById('checkProgress');
  const liveCount = document.getElementById('liveCount');
  const deadCount = document.getElementById('deadCount');

  startCheckBtn.addEventListener('click', () => {
    startCheckBtn.style.display = 'none';
    stopCheckBtn.style.display = 'inline-block';
    
    chrome.runtime.sendMessage({ action: 'startChecker' });
  });

  stopCheckBtn.addEventListener('click', () => {
    const originalText = stopCheckBtn.textContent;
    stopCheckBtn.textContent = 'Stopping...';
    stopCheckBtn.disabled = true;
    stopCheckBtn.style.opacity = '0.7';
    
    chrome.runtime.sendMessage({ action: 'stopChecker' }, () => {
      // We don't immediately hide the stop button here.
      // We wait for the 'checkComplete' message from background.js
      // which will be sent once the background loop actually finishes its current iteration and cleans up.
    });
  });

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'checkProgress') {
      checkProgress.textContent = `${request.index} / ${request.total}`;
      
      // Update counts (this is a bit naive, better to recalculate from storage in a real app)
      chrome.storage.local.get(['proxies'], (result) => {
        const proxies = result.proxies || [];
        const live = proxies.filter(p => p.status === 'live').length;
        const dead = proxies.filter(p => p.status === 'dead').length;
        liveCount.textContent = live;
        deadCount.textContent = dead;
      });
    }
    
    if (request.action === 'checkComplete') {
      startCheckBtn.style.display = 'inline-block';
      stopCheckBtn.style.display = 'none';
      stopCheckBtn.textContent = 'Stop'; // Reset text for next time
      stopCheckBtn.disabled = false;
      stopCheckBtn.style.opacity = '1';
      
      alert('Bulk check complete or stopped!');
      if (document.getElementById('page-list').classList.contains('active')) {
        renderProxyList();
      }
    }
  });

  // Rotation Settings Logic
  const rotationIntervalInput = document.getElementById('rotationInterval');
  const saveRotationSettingsBtn = document.getElementById('saveRotationSettingsBtn');
  const rotationProxyList = document.getElementById('rotationProxyList');

  function renderRotationSettings() {
    chrome.storage.local.get(['proxies', 'rotationList', 'rotationInterval'], (result) => {
      const proxies = result.proxies || [];
      const rotationList = result.rotationList || [];
      const interval = result.rotationInterval || 5;
      
      rotationIntervalInput.value = interval;
      
      const liveProxies = proxies.filter(p => p.status === 'live');
      rotationProxyList.innerHTML = '';
      
      if (liveProxies.length === 0) {
        rotationProxyList.innerHTML = '<p style="color: #5f6368; font-style: italic;">No live proxies found. Please run the Bulk Checker first.</p>';
        return;
      }
      
      // Add "Select All" checkbox
      const selectAllDiv = document.createElement('div');
      selectAllDiv.style.marginBottom = '12px';
      selectAllDiv.style.paddingBottom = '12px';
      selectAllDiv.style.borderBottom = '1px solid #dadce0';
      
      const selectAllCb = document.createElement('input');
      selectAllCb.type = 'checkbox';
      selectAllCb.id = 'selectAllRotation';
      selectAllCb.checked = rotationList.length === 0 || rotationList.length === liveProxies.length;
      
      const selectAllLabel = document.createElement('label');
      selectAllLabel.htmlFor = 'selectAllRotation';
      selectAllLabel.textContent = ' Select All';
      selectAllLabel.style.fontWeight = 'bold';
      
      selectAllDiv.appendChild(selectAllCb);
      selectAllDiv.appendChild(selectAllLabel);
      rotationProxyList.appendChild(selectAllDiv);
      
      // Add individual checkboxes
      liveProxies.forEach(proxy => {
        const div = document.createElement('div');
        div.style.marginBottom = '8px';
        
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'rotation-cb';
        cb.value = proxy.id;
        cb.id = `rot-${proxy.id}`;
        cb.checked = rotationList.length === 0 || rotationList.includes(proxy.id);
        
        const label = document.createElement('label');
        label.htmlFor = `rot-${proxy.id}`;
        label.textContent = ` ${proxy.host}:${proxy.port} (${proxy.scheme.toUpperCase()})`;
        label.style.fontFamily = 'monospace';
        
        div.appendChild(cb);
        div.appendChild(label);
        rotationProxyList.appendChild(div);
      });
      
      // Select All logic
      selectAllCb.addEventListener('change', (e) => {
        document.querySelectorAll('.rotation-cb').forEach(cb => {
          cb.checked = e.target.checked;
        });
      });
    });
  }

  if (saveRotationSettingsBtn) {
    saveRotationSettingsBtn.addEventListener('click', () => {
      const interval = parseInt(rotationIntervalInput.value, 10);
      if (isNaN(interval) || interval < 1) {
        alert('Please enter a valid interval (minimum 1 minute).');
        return;
      }
      
      const selectedIds = [];
      document.querySelectorAll('.rotation-cb').forEach(cb => {
        if (cb.checked) {
          selectedIds.push(cb.value);
        }
      });
      
      chrome.storage.local.set({ 
        rotationInterval: interval,
        rotationList: selectedIds
      }, () => {
        alert('Rotation settings saved successfully!');
        // If currently rotating, restart it to apply new settings
        chrome.storage.local.get(['isRotating'], (res) => {
          if (res.isRotating) {
            chrome.runtime.sendMessage({ action: 'startRotation' });
          }
        });
      });
    });
  }

  // Settings Logic
  document.getElementById('clearDataBtn').addEventListener('click', () => {
    if (confirm('Are you sure you want to clear all proxies and settings?')) {
      chrome.storage.local.clear(() => {
        alert('All data cleared.');
        renderProxyList();
      });
    }
  });
});