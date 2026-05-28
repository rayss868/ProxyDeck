document.addEventListener('DOMContentLoaded', () => {
  const statusBadge = document.getElementById('statusBadge');
  const activeProxyEl = document.getElementById('activeProxy');
  const activeProtocolEl = document.getElementById('activeProtocol');
  const activeIpEl = document.getElementById('activeIp');
  const connectBtn = document.getElementById('connectBtn');
  const disconnectBtn = document.getElementById('disconnectBtn');
  const openDashboardBtn = document.getElementById('openDashboardBtn');
  const recentList = document.getElementById('recentList');
  const toggleRotationBtn = document.getElementById('toggleRotationBtn');
  const liveProxiesHeader = document.getElementById('liveProxiesHeader');
  const liveProxiesContent = document.getElementById('liveProxiesContent');
  const collapseIcon = document.getElementById('collapseIcon');
  const proxySearch = document.getElementById('proxySearch');
  const liveCountBadge = document.getElementById('liveCountBadge');

  let allLiveProxies = [];

  // Collapse/Expand Logic
  let isCollapsed = false;
  liveProxiesHeader.addEventListener('click', () => {
    isCollapsed = !isCollapsed;
    if (isCollapsed) {
      liveProxiesContent.style.display = 'none';
      collapseIcon.style.transform = 'rotate(180deg)';
    } else {
      liveProxiesContent.style.display = 'flex';
      collapseIcon.style.transform = 'rotate(0deg)';
    }
  });

  // Search Logic
  proxySearch.addEventListener('input', (e) => {
    const searchTerm = e.target.value.toLowerCase();
    renderProxyList(allLiveProxies.filter(p => {
      const searchString = `${p.host}:${p.port} ${p.countryCode || ''} ${p.city || ''} ${p.regionName || ''}`.toLowerCase();
      return searchString.includes(searchTerm);
    }));
  });

  function updateUI(activeProxy, isRotating = false) {
    if (isRotating) {
      statusBadge.textContent = 'Rotating';
      statusBadge.className = 'status-badge connected';
      statusBadge.style.backgroundColor = '#e8f0fe';
      statusBadge.style.color = '#1a73e8';
      toggleRotationBtn.textContent = 'Stop Rotation';
    } else if (activeProxy) {
      statusBadge.textContent = 'Connected';
      statusBadge.className = 'status-badge connected';
      statusBadge.style.backgroundColor = '';
      statusBadge.style.color = '';
      toggleRotationBtn.textContent = 'Start Rotation';
    } else {
      statusBadge.textContent = 'Disconnected';
      statusBadge.className = 'status-badge';
      statusBadge.style.backgroundColor = '';
      statusBadge.style.color = '';
      toggleRotationBtn.textContent = 'Start Rotation';
    }

    if (activeProxy) {
      activeProxyEl.textContent = `${activeProxy.host}:${activeProxy.port}`;
      activeProtocolEl.textContent = activeProxy.scheme.toUpperCase();
      activeIpEl.textContent = activeProxy.exitIp || 'Unknown';
      
      connectBtn.style.display = 'none';
      disconnectBtn.style.display = 'block';
    } else {
      activeProxyEl.textContent = '-';
      activeProtocolEl.textContent = '-';
      activeIpEl.textContent = '-';
      
      connectBtn.style.display = 'block';
      disconnectBtn.style.display = 'none';
    }
  }

  function renderProxyList(proxiesToRender) {
    if (proxiesToRender.length > 0) {
      recentList.innerHTML = '';
      
      // Group by country
      const groupedProxies = {};
      proxiesToRender.forEach(proxy => {
        const country = proxy.countryCode || 'Unknown';
        if (!groupedProxies[country]) {
          groupedProxies[country] = [];
        }
        groupedProxies[country].push(proxy);
      });

      for (const [country, countryProxies] of Object.entries(groupedProxies)) {
        const groupDiv = document.createElement('div');
        groupDiv.className = 'country-group';

        const header = document.createElement('div');
        header.className = 'country-header';
        
        let flagUrl = '';
        if (country !== 'Unknown') {
          flagUrl = `https://flagcdn.com/16x12/${country.toLowerCase()}.png`;
        }

        header.innerHTML = `
          <div style="display: flex; align-items: center; gap: 8px;">
            ${flagUrl ? `<img src="${flagUrl}" alt="${country}" style="border-radius: 2px;">` : '<div style="width: 16px; height: 12px; background: #e5e7eb; border-radius: 2px;"></div>'}
            <span>${country === 'Unknown' ? 'Unknown Location' : country}</span>
            <span style="background: #e5e7eb; color: #4b5563; padding: 2px 6px; border-radius: 10px; font-size: 10px;">${countryProxies.length}</span>
          </div>
          <svg class="group-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="transition: transform 0.2s;"><polyline points="6 9 12 15 18 9"></polyline></svg>
        `;

        const proxiesList = document.createElement('ul');
        proxiesList.className = 'country-proxies';
        
        // Expand ONLY if searching
        if (proxySearch.value.trim() !== '') {
          proxiesList.classList.add('expanded');
          header.classList.add('expanded');
          header.querySelector('.group-icon').style.transform = 'rotate(180deg)';
        }

        header.addEventListener('click', () => {
          const isExpanded = proxiesList.classList.contains('expanded');
          if (isExpanded) {
            proxiesList.classList.remove('expanded');
            header.classList.remove('expanded');
            header.querySelector('.group-icon').style.transform = 'rotate(0deg)';
          } else {
            proxiesList.classList.add('expanded');
            header.classList.add('expanded');
            header.querySelector('.group-icon').style.transform = 'rotate(180deg)';
          }
        });

        countryProxies.forEach(proxy => {
          const li = document.createElement('li');
          li.className = 'recent-item';
          li.style.padding = '10px 12px';

          const span = document.createElement('span');
          span.className = 'recent-proxy';
          span.style.marginLeft = '0'; // Remove margin since checkbox is gone
          
          let locationStr = '';
          if (proxy.city || proxy.regionName) {
            locationStr = ` <span style="font-size: 10px; color: var(--text-muted); display: block; margin-top: 2px;">${[proxy.city, proxy.regionName].filter(Boolean).join(', ')}</span>`;
          }
          
          span.innerHTML = `<div>${proxy.host}:${proxy.port}</div>${locationStr}`;
          span.title = `${proxy.host}:${proxy.port}`;
          
          const btn = document.createElement('button');
          btn.className = 'btn btn-outline btn-small';
          btn.textContent = 'Apply';
          btn.onclick = () => {
            chrome.runtime.sendMessage({ action: 'applyProxy', proxy: proxy }, (response) => {
              if (response && response.success) {
                updateUI(proxy, false);
                chrome.runtime.sendMessage({ action: 'stopRotation', disconnect: false });
              }
            });
          };
          
          li.appendChild(span);
          li.appendChild(btn);
          proxiesList.appendChild(li);
        });

        groupDiv.appendChild(header);
        groupDiv.appendChild(proxiesList);
        recentList.appendChild(groupDiv);
      }
    } else {
      recentList.innerHTML = '<li class="recent-item"><span class="recent-proxy">No proxies match your search.</span></li>';
    }
  }

  function loadRecentProxies() {
    chrome.storage.local.get(['proxies'], (result) => {
      const proxies = result.proxies || [];
      allLiveProxies = proxies.filter(p => p.status === 'live');
      liveCountBadge.textContent = allLiveProxies.length;
      
      if (allLiveProxies.length === 0) {
        recentList.innerHTML = '<li class="recent-item"><span class="recent-proxy">No live proxies found. Run checker first.</span></li>';
        proxySearch.disabled = true;
      } else {
        proxySearch.disabled = false;
        renderProxyList(allLiveProxies);
      }
    });
  }

  function updateRotationList() {
    const checkboxes = document.querySelectorAll('.checkbox-rotate');
    const selectedIds = [];
    checkboxes.forEach(cb => {
      if (cb.checked) {
        selectedIds.push(cb.dataset.id);
      }
    });
    chrome.storage.local.set({ rotationList: selectedIds });
  }

  chrome.storage.local.get(['activeProxy', 'isRotating'], (result) => {
    updateUI(result.activeProxy, result.isRotating);
  });

  loadRecentProxies();

  connectBtn.addEventListener('click', () => {
    // For MVP, if they click connect from popup without selecting, just open dashboard
    chrome.runtime.openOptionsPage();
  });

  disconnectBtn.addEventListener('click', () => {
    const originalText = disconnectBtn.textContent;
    disconnectBtn.textContent = 'Disconnecting...';
    disconnectBtn.disabled = true;
    disconnectBtn.style.opacity = '0.7';
    
    chrome.runtime.sendMessage({ action: 'disconnectProxy' }, (response) => {
      disconnectBtn.disabled = false;
      disconnectBtn.style.opacity = '1';
      disconnectBtn.textContent = originalText;
      
      if (response && response.success) {
        updateUI(null, false);
      }
    });
  });

  toggleRotationBtn.addEventListener('click', () => {
    chrome.storage.local.get(['isRotating'], (result) => {
      if (result.isRotating) {
        chrome.runtime.sendMessage({ action: 'stopRotation' }, () => {
          updateUI(null, false);
        });
      } else {
        chrome.runtime.sendMessage({ action: 'startRotation' }, () => {
          // UI will update via storage listener or we can just fetch again
          setTimeout(() => {
            chrome.storage.local.get(['activeProxy', 'isRotating'], (res) => {
              updateUI(res.activeProxy, res.isRotating);
            });
          }, 100);
        });
      }
    });
  });

  openDashboardBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
});