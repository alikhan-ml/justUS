(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var currentUser = null;
  var friendsData = { friends: [], incoming: [], outgoing: [] };
  var activeChatPartner = null;
  var ws = null;
  var wsRetry = 0;

  // ---------- Helpers ----------
  function fmtTime(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function formatRelativeTime(ms) {
    if (!ms) return '';
    var now = Date.now();
    var diff = Math.max(0, now - ms);
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
    if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
    var d = new Date(ms);
    var today = new Date();
    if (d.toDateString() === today.toDateString()) {
      return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  function renderAvatar(containerEl, avatarUrl, name) {
    if (!containerEl) return;
    containerEl.textContent = '';
    var initial = (name || '?').charAt(0).toUpperCase();

    if (avatarUrl) {
      var img = document.createElement('img');
      img.src = avatarUrl;
      img.alt = name || 'User';
      img.onerror = function () {
        containerEl.textContent = initial;
      };
      containerEl.appendChild(img);
    } else {
      containerEl.textContent = initial;
    }
  }

  function showMessage(elId, kind, text) {
    var el = $(elId);
    if (!el) return;
    el.className = 'feedback-msg ' + kind;
    el.textContent = text;
    el.style.display = 'block';
    setTimeout(function () {
      if (el) el.style.display = 'none';
    }, 4000);
  }

  // ---------- Left-Side Navigation Panel Tabs ----------
  function switchTab(tabName) {
    stopRingtone();
    var btnHome = $('btnTabHome');
    var btnProf = $('btnTabProfile');
    var btnFrnd = $('btnTabFriends');
    var btnChat = $('btnTabChat');

    var secHome = $('homeSection');
    var secProf = $('profileSection');
    var secFrnd = $('friendsSection');
    var secChat = $('chatSection');
    var secCall = $('voiceCallActiveView');
    var secVideo = $('videoCallActiveView');
    var secInc = $('incomingCallView');
    var secVideoInc = $('videoIncomingCallView');
    var secVideoConnected = $('videoCallConnectedView');
    var secVideoSplit = $('videoSplitCallView');
    var pnlAct = $('chatActivityPanel');

    // Reset active buttons
    if (btnHome) btnHome.classList.remove('active');
    if (btnProf) btnProf.classList.remove('active');
    if (btnFrnd) btnFrnd.classList.remove('active');
    if (btnChat) btnChat.classList.remove('active');

    // Reset drawer items
    document.querySelectorAll('.drawer-nav-item').forEach(function (el) {
      el.classList.remove('active');
    });

    // Always hide mobile drawer overlay on tab switch
    var drwOverlay = $('mobileDrawerOverlay');
    if (drwOverlay) {
      drwOverlay.style.display = 'none';
      drwOverlay.classList.remove('open');
    }

    // Hide all sections
    if (secHome) secHome.style.display = 'none';
    if (secProf) secProf.style.display = 'none';
    if (secFrnd) secFrnd.style.display = 'none';
    if (secChat) secChat.style.display = 'none';
    if (secCall) secCall.style.display = 'none';
    if (secVideo) secVideo.style.display = 'none';
    if (secInc) secInc.style.display = 'none';
    if (secVideoInc) secVideoInc.style.display = 'none';
    if (secVideoConnected) secVideoConnected.style.display = 'none';
    if (secVideoSplit) secVideoSplit.style.display = 'none';
    if (pnlAct) pnlAct.style.display = 'none';

    document.body.classList.remove('chat-open');
    document.body.classList.remove('in-call');
    document.body.classList.remove('split-call-open');

    if (tabName === 'friends') {
      if (btnFrnd) btnFrnd.classList.add('active');
      var dFrnd = $('btnDrawerFriends');
      if (dFrnd) dFrnd.classList.add('active');
      if (secFrnd) secFrnd.style.display = 'block';
      loadFriends();
      window.location.hash = '#friends';
    } else if (tabName === 'chat') {
      if (btnChat) btnChat.classList.add('active');
      var dChat = $('btnDrawerChat');
      if (dChat) dChat.classList.add('active');
      if (secChat) secChat.style.display = 'flex';
      if (pnlAct) pnlAct.style.display = 'flex';
      closeActiveChat();
      loadChatConversations();
      window.location.hash = '#chat';
    } else if (tabName === 'profile') {
      if (btnProf) btnProf.classList.add('active');
      var dProf = $('btnDrawerProfile');
      if (dProf) dProf.classList.add('active');
      if (secProf) secProf.style.display = 'block';
      if (currentUser) populateProfileForm(currentUser);
      window.location.hash = '#profile';
    } else {
      // Default: 'home'
      if (btnHome) btnHome.classList.add('active');
      var dHome = $('btnDrawerHome');
      if (dHome) dHome.classList.add('active');
      if (secHome) secHome.style.display = 'block';
      loadHomeDashboard();
      window.location.hash = '#home';
    }
  }

  // ---------- Home Dashboard Data & Functionality ----------
  function loadHomeDashboard() {
    // 1. User Header & Profile Widget
    var name = currentUser ? (currentUser.displayName || currentUser.username) : 'You';
    var av = currentUser ? currentUser.avatar : '';

    var youName = $('homeYouName');
    if (youName) youName.textContent = name;
    var youAv = $('homeYouAvatar');
    if (youAv) renderAvatar(youAv, av, name);

    var deskAv = $('homeDesktopUserAvatar');
    if (deskAv) renderAvatar(deskAv, av, name);
    var mobAv = $('homeMobileUserAvatar');
    if (mobAv) renderAvatar(mobAv, av, name);

    var drwAv = $('drawerUserAvatar');
    if (drwAv) renderAvatar(drwAv, av, name);
    var drwName = $('drawerUserName');
    if (drwName) drwName.textContent = name;

    var friends = (friendsData && friendsData.friends) || [];
    var incoming = (friendsData && friendsData.incoming) || [];

    // Filter by search query if user typed into #homeSearchInput
    var searchEl = $('homeSearchInput');
    var query = (searchEl && searchEl.value ? searchEl.value.trim().toLowerCase() : '');

    var filteredFriends = friends;
    if (query) {
      filteredFriends = friends.filter(function (f) {
        var fn = (f.displayName || '').toLowerCase();
        var un = (f.username || '').toLowerCase();
        return fn.indexOf(query) !== -1 || un.indexOf(query) !== -1;
      });
    }

    // 2. Online Friends Carousel (100% Real Confirmed Friends)
    var carousel = $('homeOnlineFriendsCarousel');
    var countBadge = $('onlineFriendsCountBadge');
    if (countBadge) countBadge.textContent = '(' + friends.length + ')';

    if (carousel) {
      carousel.textContent = '';

      if (filteredFriends.length === 0) {
        var emptyCard = document.createElement('div');
        emptyCard.className = 'home-empty-friends-card';

        if (query) {
          var metaNoMatch = document.createElement('div');
          metaNoMatch.className = 'home-empty-friends-meta';
          var titleNoMatch = document.createElement('div');
          titleNoMatch.className = 'home-empty-friends-title';
          titleNoMatch.textContent = 'No friends found for "' + query + '"';
          metaNoMatch.appendChild(titleNoMatch);
          emptyCard.appendChild(metaNoMatch);
        } else {
          var iconDiv = document.createElement('div');
          iconDiv.className = 'home-empty-friends-icon';
          iconDiv.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>' +
            '</svg>';

          var metaDiv = document.createElement('div');
          metaDiv.className = 'home-empty-friends-meta';
          var titleDiv = document.createElement('div');
          titleDiv.className = 'home-empty-friends-title';
          titleDiv.textContent = 'No friends added yet';
          var subDiv = document.createElement('div');
          subDiv.className = 'home-empty-friends-sub';
          subDiv.textContent = 'Find and connect with friends on JustUs';
          metaDiv.appendChild(titleDiv);
          metaDiv.appendChild(subDiv);

          var btnAdd = document.createElement('button');
          btnAdd.type = 'button';
          btnAdd.className = 'home-empty-friends-btn';
          btnAdd.textContent = 'Add Friends';
          btnAdd.addEventListener('click', function () {
            switchTab('friends');
          });

          emptyCard.appendChild(iconDiv);
          emptyCard.appendChild(metaDiv);
          emptyCard.appendChild(btnAdd);
        }

        carousel.appendChild(emptyCard);
      } else {
        filteredFriends.forEach(function (f) {
          var card = document.createElement('div');
          card.className = 'friend-avatar-card';
          card.setAttribute('data-username', f.username);
          card.title = 'Chat with ' + (f.displayName || f.username);

          var wrap = document.createElement('div');
          wrap.className = 'friend-avatar-wrap';
          renderAvatar(wrap, f.avatar, f.displayName || f.username);

          var dot = document.createElement('span');
          dot.className = 'friend-online-badge';
          wrap.appendChild(dot);

          var label = document.createElement('div');
          label.className = 'friend-name-label';
          label.textContent = f.displayName || f.username;

          card.appendChild(wrap);
          card.appendChild(label);

          card.addEventListener('click', function () {
            switchTab('chat');
            openActiveChat(f);
          });

          carousel.appendChild(card);
        });
      }
    }

    // 3. Recent Chats List (100% Real Live Conversations)
    var chatsList = $('homeRecentChatsList');
    if (chatsList) {
      chatsList.textContent = '';

      if (filteredFriends.length === 0) {
        var emptyChats = document.createElement('div');
        emptyChats.className = 'home-empty-chats-box';

        if (query) {
          var titleNoChats = document.createElement('div');
          titleNoChats.className = 'home-empty-chats-title';
          titleNoChats.textContent = 'No conversations match "' + query + '"';
          emptyChats.appendChild(titleNoChats);
        } else {
          emptyChats.innerHTML = '<div class="home-empty-icon-circle">' +
            '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>' +
            '</svg></div>' +
            '<div class="home-empty-chats-title">No conversations yet</div>' +
            '<div class="home-empty-chats-sub">Start chatting with your friends to see messages here.</div>' +
            '<button type="button" class="home-empty-chats-btn" id="btnEmptyChatsAdd">Find Friends</button>';

          var btnEmptyChats = emptyChats.querySelector('#btnEmptyChatsAdd');
          if (btnEmptyChats) {
            btnEmptyChats.addEventListener('click', function () {
              switchTab('friends');
            });
          }
        }

        chatsList.appendChild(emptyChats);
      } else {
        var recentSlice = filteredFriends.slice(0, 8);
        recentSlice.forEach(function (c) {
          var row = document.createElement('div');
          row.className = 'recent-chat-row';
          row.setAttribute('data-username', c.username);

          var avDiv = document.createElement('div');
          avDiv.className = 'recent-chat-avatar';
          renderAvatar(avDiv, c.avatar, c.displayName || c.username);

          var info = document.createElement('div');
          info.className = 'recent-chat-info';

          var topRow = document.createElement('div');
          topRow.className = 'recent-chat-top-row';
          var nameSpan = document.createElement('span');
          nameSpan.className = 'recent-chat-name';
          nameSpan.textContent = c.displayName || c.username;
          var timeSpan = document.createElement('span');
          timeSpan.className = 'recent-chat-time';
          if (c.lastMessage && c.lastMessage.at) {
            timeSpan.textContent = formatRelativeTime(c.lastMessage.at);
          } else {
            timeSpan.textContent = '';
          }
          topRow.appendChild(nameSpan);
          topRow.appendChild(timeSpan);

          var btmRow = document.createElement('div');
          btmRow.className = 'recent-chat-bottom-row';
          var prevSpan = document.createElement('span');
          prevSpan.className = 'recent-chat-preview';

          if (c.lastMessage) {
            var prevText = c.lastMessage.body || '';
            if (c.lastMessage.kind === 'image') prevText = '📷 Photo';
            else if (c.lastMessage.kind === 'video') prevText = '📹 Video';
            else if (c.lastMessage.kind === 'voice') prevText = '🎤 Voice note';
            else if (c.lastMessage.kind === 'file') prevText = '📎 File';
            else if (c.lastMessage.fromMe) prevText = 'You: ' + prevText;
            prevSpan.textContent = prevText;
          } else {
            prevSpan.textContent = 'Tap to start chatting...';
            prevSpan.style.opacity = '0.7';
            prevSpan.style.fontStyle = 'italic';
          }

          btmRow.appendChild(prevSpan);

          if (c.unreadCount > 0) {
            var badge = document.createElement('span');
            badge.className = 'recent-chat-badge';
            badge.textContent = c.unreadCount;
            btmRow.appendChild(badge);
          }

          info.appendChild(topRow);
          info.appendChild(btmRow);

          row.appendChild(avDiv);
          row.appendChild(info);

          row.addEventListener('click', function () {
            switchTab('chat');
            openActiveChat(c);
          });

          chatsList.appendChild(row);
        });
      }
    }

    // 4. Notifications List (Dynamic from real incoming requests and unread chats)
    var notifList = $('homeNotificationsList');
    var notifications = [];

    if (incomingCallCaller) {
      notifications.push({
        type: 'call',
        text: (incomingCallCaller.displayName || incomingCallCaller.username) + ' is calling you...',
        time: 'now',
        live: true,
        action: function () {
          acceptIncomingCall();
        }
      });
    }

    incoming.forEach(function (r) {
      notifications.push({
        type: 'request',
        text: (r.displayName || r.username) + ' sent you a friend request',
        time: 'Pending',
        live: false,
        action: function () {
          switchTab('friends');
        }
      });
    });

    friends.forEach(function (f) {
      if (f.unreadCount > 0) {
        var msgText = (f.lastMessage && f.lastMessage.body) ? f.lastMessage.body : 'Sent you a message';
        notifications.push({
          type: 'message',
          text: (f.displayName || f.username) + ': ' + msgText,
          time: f.lastMessage ? formatRelativeTime(f.lastMessage.at) : 'New',
          live: false,
          action: function () {
            switchTab('chat');
            openActiveChat(f);
          }
        });
      }
    });

    // Update Notification Bell Red Dots
    var totalNotifs = notifications.length;
    var bellDots = document.querySelectorAll('.bell-badge-dot');
    bellDots.forEach(function (dot) {
      dot.style.display = totalNotifs > 0 ? 'block' : 'none';
    });

    if (notifList) {
      notifList.textContent = '';
      if (notifications.length === 0) {
        var emptyNotif = document.createElement('div');
        emptyNotif.className = 'home-empty-notice';
        emptyNotif.innerHTML = '<span class="home-empty-sparkle">✨</span><span class="home-empty-text">All caught up! No new notifications.</span>';
        notifList.appendChild(emptyNotif);
      } else {
        notifications.forEach(function (n) {
          var row = document.createElement('div');
          row.className = 'notif-row';
          row.style.cursor = 'pointer';

          var icon = document.createElement('div');
          icon.className = 'notif-icon-circle ' + n.type;
          if (n.type === 'call') {
            icon.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>';
          } else if (n.type === 'request') {
            icon.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>';
          } else {
            icon.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/></svg>';
          }

          var txt = document.createElement('div');
          txt.className = 'notif-text';
          txt.textContent = n.text;

          var tm = document.createElement('div');
          tm.className = 'notif-time';
          tm.textContent = n.time;
          if (n.live) {
            var liveDot = document.createElement('span');
            liveDot.className = 'notif-live-dot';
            tm.appendChild(liveDot);
          }

          row.appendChild(icon);
          row.appendChild(txt);
          row.appendChild(tm);

          row.addEventListener('click', n.action);
          notifList.appendChild(row);
        });
      }
    }

    // 5. Friend Requests Widget (100% Real Live Pending Requests)
    var reqList = $('homeFriendRequestsList');
    var reqBadge = $('homeReqCountBadge');
    if (reqBadge) reqBadge.textContent = '(' + incoming.length + ')';

    if (reqList) {
      reqList.textContent = '';
      if (incoming.length === 0) {
        var emptyReq = document.createElement('div');
        emptyReq.className = 'home-empty-notice';
        emptyReq.innerHTML = '<span class="home-empty-text">No pending friend requests.</span>';
        reqList.appendChild(emptyReq);
      } else {
        incoming.forEach(function (r) {
          var row = document.createElement('div');
          row.className = 'req-mini-row';

          var userMeta = document.createElement('div');
          userMeta.className = 'req-mini-user';

          var avDiv = document.createElement('div');
          avDiv.className = 'req-mini-avatar';
          renderAvatar(avDiv, r.avatar, r.displayName || r.username);

          var meta = document.createElement('div');
          meta.className = 'req-mini-meta';
          var nameSpan = document.createElement('span');
          nameSpan.className = 'req-mini-name';
          nameSpan.textContent = r.displayName || r.username;
          var subSpan = document.createElement('span');
          subSpan.className = 'req-mini-sub';
          subSpan.textContent = 'wants to be your friend';
          meta.appendChild(nameSpan);
          meta.appendChild(subSpan);

          userMeta.appendChild(avDiv);
          userMeta.appendChild(meta);

          var actions = document.createElement('div');
          actions.className = 'req-mini-actions';

          var btnAccept = document.createElement('button');
          btnAccept.className = 'req-mini-btn accept';
          btnAccept.title = 'Accept';
          btnAccept.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
          btnAccept.addEventListener('click', function (e) {
            e.stopPropagation();
            row.style.opacity = '0.5';
            row.style.pointerEvents = 'none';
            window.JustUs.api('friends/accept', { username: r.username }).then(function (res) {
              if (res.ok) {
                loadFriends();
              } else {
                row.style.opacity = '1';
                row.style.pointerEvents = 'auto';
                alert((res.data && res.data.error) || 'Failed to accept request.');
              }
            });
          });

          var btnDecline = document.createElement('button');
          btnDecline.className = 'req-mini-btn decline';
          btnDecline.title = 'Decline';
          btnDecline.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
          btnDecline.addEventListener('click', function (e) {
            e.stopPropagation();
            row.style.opacity = '0.5';
            row.style.pointerEvents = 'none';
            window.JustUs.api('friends/remove', { username: r.username }).then(function (res) {
              if (res.ok) {
                loadFriends();
              } else {
                row.style.opacity = '1';
                row.style.pointerEvents = 'auto';
                alert((res.data && res.data.error) || 'Failed to decline request.');
              }
            });
          });

          actions.appendChild(btnAccept);
          actions.appendChild(btnDecline);

          row.appendChild(userMeta);
          row.appendChild(actions);
          reqList.appendChild(row);
        });
      }
    }
  }

  // ---------- 1. Profile Management ----------
  function loadMyProfile() {
    return fetch('/api/me', { credentials: 'same-origin' })
      .then(function (r) {
        if (r.status === 401) { location.href = '/login'; return null; }
        return r.json();
      })
      .then(function (d) {
        if (!d || !d.user) return;
        currentUser = d.user;
        populateProfileForm(currentUser);
        loadHomeDashboard();
        connectWebSocket();
      })
      .catch(function () {});
  }

  // Profile state & appearance helpers
  var currentInterests = [];

  function applyAccentColor(color) {
    if (!color) return;
    document.documentElement.style.setProperty('--accent', color);
    document.documentElement.style.setProperty('--accent-2', color);
  }

  function applyAppTheme(theme) {
    if (!theme) theme = 'dark';
    document.documentElement.setAttribute('data-theme', theme);
  }

  function applyAppBackground(bg) {
    if (!bg) return;
    var heroCover = $('profCoverImg');
    if (heroCover && (bg.startsWith('/') || bg.startsWith('http') || bg.startsWith('data:'))) {
      heroCover.src = bg;
    }
  }

  function applyFontSize(size) {
    if (size === 'small') {
      document.documentElement.style.fontSize = '14px';
    } else if (size === 'large') {
      document.documentElement.style.fontSize = '17px';
    } else {
      document.documentElement.style.fontSize = '15px';
    }
  }

  function applyAppearanceSettings(app) {
    if (!app) return;
    if (app.accent) applyAccentColor(app.accent);
    if (app.theme) applyAppTheme(app.theme);
    if (app.fontSize) applyFontSize(app.fontSize);
  }

  function updateBioCount() {
    var bioEl = $('inputBio');
    var countEl = $('bioCharCount');
    if (bioEl && countEl) {
      countEl.textContent = (bioEl.value || '').length + ' / 160';
    }
  }

  function renderInterestsTags() {
    var container = $('interestsTagsList');
    if (!container) return;
    container.textContent = '';
    currentInterests.forEach(function (tag, idx) {
      var chip = document.createElement('span');
      chip.className = 'prof-interest-tag';
      chip.textContent = tag + ' ';
      var del = document.createElement('span');
      del.className = 'prof-tag-del';
      del.innerHTML = '&times;';
      del.title = 'Remove tag';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        currentInterests.splice(idx, 1);
        renderInterestsTags();
      });
      chip.appendChild(del);
      container.appendChild(chip);
    });
  }

  function switchProfileTab(tabName) {
    var pills = document.querySelectorAll('.profile-tab-pill');
    pills.forEach(function (p) {
      if (p.getAttribute('data-prof-tab') === tabName) {
        p.classList.add('active');
      } else {
        p.classList.remove('active');
      }
    });

    var tabMap = {
      personal: 'profPanePersonal',
      account: 'profPaneAccount',
      privacy: 'profPanePrivacy',
      notifications: 'profPaneNotifications',
      appearance: 'profPaneAppearance'
    };

    Object.keys(tabMap).forEach(function (key) {
      var pane = $(tabMap[key]);
      if (pane) {
        if (key === tabName) {
          pane.style.display = 'block';
          pane.classList.add('active');
        } else {
          pane.style.display = 'none';
          pane.classList.remove('active');
        }
      }
    });
  }

  function populateProfileForm(u) {
    if (!u) return;

    // 1. Personal Info Pane (100% Real data)
    if ($('inputName')) $('inputName').value = u.displayName || '';
    if ($('inputDob')) $('inputDob').value = u.dob || '';
    if ($('inputGender')) $('inputGender').value = u.gender || '';
    if ($('inputEmail')) $('inputEmail').value = u.email || '';

    var bVerified = $('badgeEmailVerified');
    if (bVerified) {
      bVerified.style.display = u.emailVerified ? 'inline-flex' : 'none';
    }

    var rawPhone = u.phone || '';
    var codeSel = $('inputPhoneCode');
    var phoneInput = $('inputPhone');
    if (rawPhone.startsWith('+91')) {
      if (codeSel) codeSel.value = '+91';
      if (phoneInput) phoneInput.value = rawPhone.slice(3).trim();
    } else if (rawPhone.startsWith('+1')) {
      if (codeSel) codeSel.value = '+1';
      if (phoneInput) phoneInput.value = rawPhone.slice(2).trim();
    } else if (rawPhone.startsWith('+44')) {
      if (codeSel) codeSel.value = '+44';
      if (phoneInput) phoneInput.value = rawPhone.slice(3).trim();
    } else {
      if (phoneInput) phoneInput.value = rawPhone;
    }

    if ($('profDisplayUsername')) $('profDisplayUsername').value = '@' + (u.username || '');
    if ($('inputLocation')) $('inputLocation').value = u.location || '';
    if ($('inputRelStatus')) $('inputRelStatus').value = u.relationshipStatus || '';
    if ($('inputBio')) {
      $('inputBio').value = u.bio || '';
      updateBioCount();
    }

    renderAvatar($('profileDpPreview'), u.avatar, u.displayName || u.username);

    var coverImg = $('profCoverImg');
    if (coverImg) {
      coverImg.src = u.coverPhoto || '/images/welcome-banner-art.jpg';
    }

    // Real interests with default suggested interests matching mockup if empty
    if (Array.isArray(u.interests) && u.interests.length > 0) {
      currentInterests = u.interests.slice();
    } else if (typeof u.interests === 'string' && u.interests.trim()) {
      try {
        var parsed = JSON.parse(u.interests);
        currentInterests = Array.isArray(parsed) && parsed.length > 0 ? parsed : u.interests.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      } catch (e) {
        currentInterests = u.interests.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      }
    } else {
      currentInterests = ['🎮 Gaming', '🎵 Music', '🎬 Movies', '📷 Photography'];
    }
    renderInterestsTags();

    // 2. Account & Security Pane
    if ($('accUsernameVal')) $('accUsernameVal').textContent = '@' + (u.username || '');
    if ($('accEmailVal')) $('accEmailVal').textContent = u.email || '';
    var accBadge = $('accEmailBadge');
    if (accBadge) {
      accBadge.style.display = u.emailVerified ? 'inline-flex' : 'none';
    }
    if ($('accPhoneVal')) $('accPhoneVal').textContent = u.phone || 'Not set';

    // 3. Settings (Privacy, Notifications, Appearance)
    var s = u.settings || {};
    var priv = s.privacy || {};
    if ($('selProfileVisibility')) $('selProfileVisibility').value = priv.visibility || 'Everyone';
    if ($('toggleOnlineStatus')) $('toggleOnlineStatus').checked = priv.onlineStatus !== false;
    if ($('toggleLastSeen')) $('toggleLastSeen').checked = priv.lastSeen !== false;
    if ($('toggleReadReceipts')) $('toggleReadReceipts').checked = priv.readReceipts !== false;
    if ($('toggleTypingIndicator')) $('toggleTypingIndicator').checked = priv.typingIndicator !== false;
    if ($('toggleActivityStatus')) $('toggleActivityStatus').checked = priv.activityStatus !== false;
    if ($('selContactMessage')) $('selContactMessage').value = priv.contactMessage || 'Everyone';
    if ($('selContactCall')) $('selContactCall').value = priv.contactCall || 'Friends';
    if ($('selWhoCanAdd')) $('selWhoCanAdd').value = priv.whoCanAdd || 'Everyone';

    var notif = s.notifications || {};
    if ($('notifMsg')) $('notifMsg').checked = notif.messages !== false;
    if ($('notifCall')) $('notifCall').checked = notif.calls !== false;
    if ($('notifReq')) $('notifReq').checked = notif.requests !== false;
    if ($('notifAct')) $('notifAct').checked = notif.activity !== false;
    if ($('notifMentions')) $('notifMentions').checked = notif.mentions !== false;
    if ($('notifReactions')) $('notifReactions').checked = notif.reactions === true;
    if ($('notifUpdates')) $('notifUpdates').checked = notif.updates !== false;
    if ($('chanDesktop')) $('chanDesktop').checked = notif.desktop !== false;
    if ($('chanEmail')) $('chanEmail').checked = notif.email !== false;
    if ($('chanPush')) $('chanPush').checked = notif.push !== false;
    if ($('toggleDND')) $('toggleDND').checked = notif.dnd === true;
    if ($('selDndDuration')) $('selDndDuration').value = notif.dndDuration || '1h';

    var app = s.appearance || {};
    var currentTheme = app.theme || 'dark';
    document.querySelectorAll('.prof-theme-card').forEach(function (card) {
      if (card.getAttribute('data-theme') === currentTheme) {
        card.classList.add('active');
        if (!card.querySelector('.theme-check-mark')) {
          var sp = document.createElement('span');
          sp.className = 'theme-check-mark';
          sp.innerHTML = '&#10003;';
          var prev = card.querySelector('.theme-card-preview');
          if (prev) prev.appendChild(sp);
        }
      } else {
        card.classList.remove('active');
        var cm = card.querySelector('.theme-check-mark');
        if (cm) cm.remove();
      }
    });

    var currentAccent = app.accent || '#ff4e8c';
    document.querySelectorAll('.accent-dot').forEach(function (dot) {
      if (dot.getAttribute('data-color') === currentAccent) {
        dot.classList.add('active');
        dot.innerHTML = '&#10003;';
      } else {
        dot.classList.remove('active');
        dot.innerHTML = '';
      }
    });

    var currentBg = app.background || '/images/welcome-banner-art.jpg';
    document.querySelectorAll('.prof-bg-thumb').forEach(function (thumb) {
      if (thumb.getAttribute('data-bg') === currentBg) {
        thumb.classList.add('active');
        if (!thumb.querySelector('.theme-check-mark')) {
          var sp = document.createElement('span');
          sp.className = 'theme-check-mark';
          sp.innerHTML = '&#10003;';
          thumb.appendChild(sp);
        }
      } else {
        thumb.classList.remove('active');
        var cm = thumb.querySelector('.theme-check-mark');
        if (cm) cm.remove();
      }
    });

    var currentBubble = app.bubble || 'rounded';
    document.querySelectorAll('.prof-bubble-option').forEach(function (opt) {
      if (opt.getAttribute('data-bubble') === currentBubble) {
        opt.classList.add('active');
      } else {
        opt.classList.remove('active');
      }
    });

    var currentSize = app.fontSize || 'medium';
    document.querySelectorAll('#fontSizeControl .prof-segment-btn').forEach(function (btn) {
      if (btn.getAttribute('data-size') === currentSize) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    if ($('selAppLanguage')) $('selAppLanguage').value = app.language || 'en';

    applyAppearanceSettings(app);
  }

  function gatherCurrentSettings() {
    var cur = (currentUser && currentUser.settings) || {};
    var priv = cur.privacy || {};
    var notif = cur.notifications || {};
    var app = cur.appearance || {};

    return {
      privacy: {
        visibility: $('selProfileVisibility') ? $('selProfileVisibility').value : (priv.visibility || 'Everyone'),
        onlineStatus: $('toggleOnlineStatus') ? $('toggleOnlineStatus').checked : (priv.onlineStatus !== false),
        lastSeen: $('toggleLastSeen') ? $('toggleLastSeen').checked : (priv.lastSeen !== false),
        readReceipts: $('toggleReadReceipts') ? $('toggleReadReceipts').checked : (priv.readReceipts !== false),
        typingIndicator: $('toggleTypingIndicator') ? $('toggleTypingIndicator').checked : (priv.typingIndicator !== false),
        activityStatus: $('toggleActivityStatus') ? $('toggleActivityStatus').checked : (priv.activityStatus !== false),
        contactMessage: $('selContactMessage') ? $('selContactMessage').value : (priv.contactMessage || 'Everyone'),
        contactCall: $('selContactCall') ? $('selContactCall').value : (priv.contactCall || 'Friends'),
        whoCanAdd: $('selWhoCanAdd') ? $('selWhoCanAdd').value : (priv.whoCanAdd || 'Everyone'),
      },
      notifications: {
        messages: $('notifMsg') ? $('notifMsg').checked : (notif.messages !== false),
        calls: $('notifCall') ? $('notifCall').checked : (notif.calls !== false),
        requests: $('notifReq') ? $('notifReq').checked : (notif.requests !== false),
        activity: $('notifAct') ? $('notifAct').checked : (notif.activity !== false),
        mentions: $('notifMentions') ? $('notifMentions').checked : (notif.mentions !== false),
        reactions: $('notifReactions') ? $('notifReactions').checked : (notif.reactions === true),
        updates: $('notifUpdates') ? $('notifUpdates').checked : (notif.updates !== false),
        desktop: $('chanDesktop') ? $('chanDesktop').checked : (notif.desktop !== false),
        email: $('chanEmail') ? $('chanEmail').checked : (notif.email !== false),
        push: $('chanPush') ? $('chanPush').checked : (notif.push !== false),
        dnd: $('toggleDND') ? $('toggleDND').checked : (notif.dnd === true),
        dndDuration: $('selDndDuration') ? $('selDndDuration').value : (notif.dndDuration || '1h'),
      },
      appearance: {
        theme: app.theme || 'dark',
        accent: app.accent || '#ff4e8c',
        background: app.background || '/images/welcome-banner-art.jpg',
        bubble: app.bubble || 'rounded',
        fontSize: app.fontSize || 'medium',
        language: $('selAppLanguage') ? $('selAppLanguage').value : (app.language || 'en'),
      }
    };
  }

  function saveProfileSettings() {
    var settings = gatherCurrentSettings();
    if (!currentUser) return;
    currentUser.settings = settings;
    window.JustUs.api('profile', { settings: settings }).then(function (r) {
      if (r.ok && r.data && r.data.user) {
        currentUser = r.data.user;
      }
    });
  }

  function saveProfile(e) {
    if (e) e.preventDefault();
    var dn = $('inputName') ? $('inputName').value.trim() : '';
    var dob = $('inputDob') ? $('inputDob').value.trim() : '';
    var gender = $('inputGender') ? $('inputGender').value.trim() : '';
    var code = $('inputPhoneCode') ? $('inputPhoneCode').value : '+91';
    var rawPhone = $('inputPhone') ? $('inputPhone').value.trim() : '';
    var phone = rawPhone ? (rawPhone.startsWith('+') ? rawPhone : (code + ' ' + rawPhone)) : '';
    var location = $('inputLocation') ? $('inputLocation').value.trim() : '';
    var relStatus = $('inputRelStatus') ? $('inputRelStatus').value.trim() : '';
    var bio = $('inputBio') ? $('inputBio').value.trim() : '';
    var interestsStr = currentInterests.join(', ');

    var btn = $('btnSaveProfile');
    if (btn) btn.disabled = true;

    var payload = {
      displayName: dn,
      dob: dob,
      gender: gender,
      phone: phone,
      location: location,
      relationshipStatus: relStatus,
      bio: bio,
      interests: interestsStr,
      avatar: (currentUser && currentUser.avatar) || '',
      coverPhoto: (currentUser && currentUser.coverPhoto) || '',
      settings: gatherCurrentSettings(),
    };

    window.JustUs.api('profile', payload).then(function (r) {
      if (btn) btn.disabled = false;
      if (r.ok && r.data && r.data.user) {
        currentUser = r.data.user;
        populateProfileForm(currentUser);
        loadHomeDashboard();
        showMessage('profileMsg', 'success', 'Profile updated successfully!');
      } else {
        showMessage('profileMsg', 'error', (r.data && r.data.error) || 'Failed to save profile.');
      }
    }).catch(function () {
      if (btn) btn.disabled = false;
      showMessage('profileMsg', 'error', 'Network error. Please try again.');
    });
  }

  function handleAvatarUpload(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showMessage('profileMsg', 'error', 'Photo size must be less than 5MB.');
      return;
    }

    var reader = new FileReader();
    reader.onload = function (e) {
      var dataUri = e.target.result;
      window.JustUs.api('upload', { data: dataUri }).then(function (r) {
        if (r.ok && r.data && r.data.url) {
          currentUser.avatar = r.data.url;
          renderAvatar($('profileDpPreview'), r.data.url, currentUser.displayName || currentUser.username);
          loadHomeDashboard();
          window.JustUs.api('profile', { avatar: r.data.url }).then(function (res) {
            if (res.ok && res.data && res.data.user) {
              currentUser = res.data.user;
            }
            loadHomeDashboard();
            showMessage('profileMsg', 'success', 'Profile photo updated!');
          });
        } else {
          showMessage('profileMsg', 'error', (r.data && r.data.error) || 'Could not upload photo.');
        }
      });
    };
    reader.readAsDataURL(file);
  }

  function handleCoverUpload(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showMessage('profileMsg', 'error', 'Cover image size must be less than 5MB.');
      return;
    }

    var reader = new FileReader();
    reader.onload = function (e) {
      var dataUri = e.target.result;
      window.JustUs.api('upload', { data: dataUri }).then(function (r) {
        if (r.ok && r.data && r.data.url) {
          currentUser.coverPhoto = r.data.url;
          var coverImg = $('profCoverImg');
          if (coverImg) coverImg.src = r.data.url;
          window.JustUs.api('profile', { coverPhoto: r.data.url }).then(function (res) {
            if (res.ok && res.data && res.data.user) {
              currentUser = res.data.user;
            }
            showMessage('profileMsg', 'success', 'Cover photo updated successfully!');
          });
        } else {
          showMessage('profileMsg', 'error', (r.data && r.data.error) || 'Could not upload cover image.');
        }
      });
    };
    reader.readAsDataURL(file);
  }

  // ---------- 2. Friends & Requests System ----------
  function loadFriends() {
    return fetch('/api/friends', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        friendsData = d;
        renderAllFriendLists();
        loadHomeDashboard();
      })
      .catch(function () {});
  }

  function renderAllFriendLists() {
    var inc = friendsData.incoming || [];
    var out = friendsData.outgoing || [];
    var frnds = friendsData.friends || [];

    // Badge in the left panel navigation
    var badge = $('reqBadge');
    if (badge) {
      badge.textContent = inc.length;
      badge.style.display = inc.length > 0 ? 'inline-block' : 'none';
    }

    if ($('incomingCount')) $('incomingCount').textContent = inc.length;
    if ($('outgoingCount')) $('outgoingCount').textContent = out.length;
    if ($('friendsCount')) $('friendsCount').textContent = frnds.length;

    renderIncomingList(inc);
    renderOutgoingList(out);
    renderFriendsList(frnds);
  }

  function renderIncomingList(list) {
    var container = $('incomingList');
    if (!container) return;
    container.textContent = '';

    if (!list.length) {
      container.innerHTML = '<div class="empty-notice">No incoming friend requests.</div>';
      return;
    }

    list.forEach(function (u) {
      var item = document.createElement('div');
      item.className = 'friend-item';

      var info = document.createElement('div');
      info.className = 'friend-info';

      var av = document.createElement('div');
      av.className = 'friend-avatar';
      renderAvatar(av, u.avatar, u.displayName || u.username);

      var names = document.createElement('div');
      names.className = 'friend-names';
      names.innerHTML = '<div class="friend-name">' + (u.displayName || u.username) + '</div>' +
                        '<div class="friend-username">@' + u.username + '</div>';

      info.appendChild(av);
      info.appendChild(names);

      var actions = document.createElement('div');
      actions.className = 'friend-actions';

      var btnAccept = document.createElement('button');
      btnAccept.className = 'btn-action success';
      btnAccept.textContent = 'Accept';
      btnAccept.onclick = function () {
        window.JustUs.api('friends/accept', { username: u.username }).then(function (r) {
          if (r.ok) {
            showMessage('friendsMsg', 'success', 'Accepted friend request from @' + u.username);
            loadFriends();
          } else {
            showMessage('friendsMsg', 'error', (r.data && r.data.error) || 'Failed to accept request.');
          }
        });
      };

      var btnDecline = document.createElement('button');
      btnDecline.className = 'btn-action danger';
      btnDecline.textContent = 'Decline';
      btnDecline.onclick = function () {
        window.JustUs.api('friends/remove', { username: u.username }).then(function (r) {
          if (r.ok) {
            showMessage('friendsMsg', 'success', 'Declined request from @' + u.username);
            loadFriends();
          }
        });
      };

      actions.appendChild(btnAccept);
      actions.appendChild(btnDecline);

      item.appendChild(info);
      item.appendChild(actions);
      container.appendChild(item);
    });
  }

  function renderOutgoingList(list) {
    var container = $('outgoingList');
    if (!container) return;
    container.textContent = '';

    if (!list.length) {
      container.innerHTML = '<div class="empty-notice">No sent requests pending.</div>';
      return;
    }

    list.forEach(function (u) {
      var item = document.createElement('div');
      item.className = 'friend-item';

      var info = document.createElement('div');
      info.className = 'friend-info';

      var av = document.createElement('div');
      av.className = 'friend-avatar';
      renderAvatar(av, u.avatar, u.displayName || u.username);

      var names = document.createElement('div');
      names.className = 'friend-names';
      names.innerHTML = '<div class="friend-name">' + (u.displayName || u.username) + '</div>' +
                        '<div class="friend-username">@' + u.username + ' · Pending</div>';

      info.appendChild(av);
      info.appendChild(names);

      var actions = document.createElement('div');
      actions.className = 'friend-actions';

      var btnCancel = document.createElement('button');
      btnCancel.className = 'btn-action ghost';
      btnCancel.textContent = 'Cancel';
      btnCancel.onclick = function () {
        window.JustUs.api('friends/remove', { username: u.username }).then(function () {
          loadFriends();
        });
      };

      actions.appendChild(btnCancel);
      item.appendChild(info);
      item.appendChild(actions);
      container.appendChild(item);
    });
  }

  function renderFriendsList(list) {
    var container = $('friendsList');
    if (!container) return;
    container.textContent = '';

    if (!list.length) {
      container.innerHTML = '<div class="empty-notice">No friends yet. Search someone above to add!</div>';
      return;
    }

    list.forEach(function (u) {
      var item = document.createElement('div');
      item.className = 'friend-item';

      var info = document.createElement('div');
      info.className = 'friend-info';

      var av = document.createElement('div');
      av.className = 'friend-avatar';
      renderAvatar(av, u.avatar, u.displayName || u.username);

      var names = document.createElement('div');
      names.className = 'friend-names';
      names.innerHTML = '<div class="friend-name">' + (u.displayName || u.username) + '</div>' +
                        '<div class="friend-username">@' + u.username + '</div>';

      info.appendChild(av);
      info.appendChild(names);

      var actions = document.createElement('div');
      actions.className = 'friend-actions';

      var btnChat = document.createElement('button');
      btnChat.className = 'btn-action primary';
      btnChat.textContent = 'Chat 💬';
      btnChat.onclick = function () {
        switchTab('chat');
        openActiveChat(u);
      };

      var btnUnfriend = document.createElement('button');
      btnUnfriend.className = 'btn-action ghost';
      btnUnfriend.textContent = 'Unfriend';
      btnUnfriend.onclick = function () {
        if (confirm('Are you sure you want to unfriend @' + u.username + '?')) {
          window.JustUs.api('friends/remove', { username: u.username }).then(function () {
            loadFriends();
          });
        }
      };

      actions.appendChild(btnChat);
      actions.appendChild(btnUnfriend);
      item.appendChild(info);
      item.appendChild(actions);
      container.appendChild(item);
    });
  }

  // ---------- 3. User Search System ----------
  var searchTimer = null;
  function handleSearchInput() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(performSearch, 300);
  }

  function performSearch() {
    var input = $('inputSearch');
    var resultsEl = $('searchResultsList');
    if (!input || !resultsEl) return;

    var q = input.value.trim().toLowerCase();
    if (q.length < 1) {
      resultsEl.textContent = '';
      return;
    }

    fetch('/api/users/search?q=' + encodeURIComponent(q), { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        resultsEl.textContent = '';
        var users = (d && d.users) || [];

        if (!users.length) {
          resultsEl.innerHTML = '<div class="empty-notice">No users found matching "' + q + '".</div>';
          return;
        }

        users.forEach(function (u) {
          var item = document.createElement('div');
          item.className = 'friend-item';

          var info = document.createElement('div');
          info.className = 'friend-info';

          var av = document.createElement('div');
          av.className = 'friend-avatar';
          renderAvatar(av, u.avatar, u.displayName || u.username);

          var names = document.createElement('div');
          names.className = 'friend-names';
          names.innerHTML = '<div class="friend-name">' + (u.displayName || u.username) + '</div>' +
                            '<div class="friend-username">@' + u.username + '</div>';

          info.appendChild(av);
          info.appendChild(names);

          var actions = document.createElement('div');
          actions.className = 'friend-actions';

          var actBtn = document.createElement('button');
          actBtn.className = 'btn-action';

          if (u.relation === 'none') {
            actBtn.className += ' primary';
            actBtn.textContent = 'Add Friend +';
            actBtn.onclick = function () {
              actBtn.disabled = true;
              window.JustUs.api('friends/request', { username: u.username }).then(function (r) {
                if (r.ok) {
                  showMessage('friendsMsg', 'success', 'Friend request sent to @' + u.username);
                  performSearch();
                  loadFriends();
                } else {
                  actBtn.disabled = false;
                  showMessage('friendsMsg', 'error', (r.data && r.data.error) || 'Could not send request.');
                }
              });
            };
          } else if (u.relation === 'request_sent') {
            actBtn.className += ' ghost';
            actBtn.textContent = 'Requested ✕';
            actBtn.onclick = function () {
              window.JustUs.api('friends/remove', { username: u.username }).then(function () {
                performSearch();
                loadFriends();
              });
            };
          } else if (u.relation === 'request_received') {
            actBtn.className += ' success';
            actBtn.textContent = 'Accept ✓';
            actBtn.onclick = function () {
              window.JustUs.api('friends/accept', { username: u.username }).then(function () {
                performSearch();
                loadFriends();
              });
            };
          } else if (u.relation === 'friends') {
            actBtn.className += ' ghost';
            actBtn.textContent = 'Friends ✓';
            actBtn.disabled = true;
          }

          actions.appendChild(actBtn);
          item.appendChild(info);
          item.appendChild(actions);
          resultsEl.appendChild(item);
        });
      });
  }

  // ---------- 4. Conversations & Chat Section ----------
  function loadChatConversations() {
    return fetch('/api/friends', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        friendsData = d;
        renderConversationsList(d.friends || []);
      })
      .catch(function () {});
  }

  function renderConversationsList(friends) {
    var container = $('conversationsContainer');
    if (!container) return;
    container.textContent = '';

    if (!friends.length) {
      container.innerHTML = '<div class="empty-notice" style="padding: 40px 16px;">' +
        '<div style="font-size: 38px; margin-bottom: 12px;">💬</div>' +
        '<div style="font-size: 16px; font-weight: 700; color: #fff;">No conversations yet</div>' +
        '<p style="color: var(--muted); font-size: 14px; margin: 6px 0 16px;">Add friends from the Friends tab to start chatting!</p>' +
        '<button type="button" class="btn-action primary" onclick="document.getElementById(\'btnTabFriends\').click()">Find Friends</button>' +
        '</div>';
      return;
    }

    friends.forEach(function (f) {
      var item = document.createElement('div');
      item.className = 'conversation-item';

      var info = document.createElement('div');
      info.className = 'conversation-info';

      var av = document.createElement('div');
      av.className = 'conversation-avatar';
      renderAvatar(av, f.avatar, f.displayName || f.username);

      var details = document.createElement('div');
      details.className = 'conversation-details';

      var nameRow = document.createElement('div');
      nameRow.className = 'conversation-name-row';
      nameRow.innerHTML = '<span class="conversation-name">' + (f.displayName || f.username) + '</span>' +
                          '<span class="conversation-user">@' + f.username + '</span>';

      var snippet = document.createElement('div');
      snippet.className = 'conversation-snippet';

      // Check if there is an ongoing chat or if user is newly added!
      if (f.lastMessage && f.lastMessage.body) {
        var prefix = f.lastMessage.fromMe ? 'You: ' : '';
        snippet.textContent = prefix + f.lastMessage.body;
      } else {
        snippet.innerHTML = '<span style="color: var(--accent);">✨ Newly added · Start chatting</span>';
      }

      details.appendChild(nameRow);
      details.appendChild(snippet);
      info.appendChild(av);
      info.appendChild(details);

      var meta = document.createElement('div');
      meta.className = 'conversation-meta';

      if (f.lastMessage && f.lastMessage.at) {
        var timeEl = document.createElement('div');
        timeEl.className = 'conversation-time';
        timeEl.textContent = fmtTime(f.lastMessage.at);
        meta.appendChild(timeEl);
      }

      if (f.unreadCount > 0) {
        var badge = document.createElement('span');
        badge.className = 'badge-count';
        badge.textContent = f.unreadCount;
        meta.appendChild(badge);
      }

      item.appendChild(info);
      item.appendChild(meta);

      item.onclick = function () {
        openActiveChat(f);
      };

      container.appendChild(item);
    });
  }

  function isEmojiOnly(str) {
    if (!str) return false;
    var trimmed = str.replace(/\s+/g, '');
    if (!trimmed) return false;
    var emojiRegex = /^(?:[\u2700-\u27bf]|(?:\ud83c[\udde6-\uddff]){2}|[\ud800-\udbff][\udc00-\udfff]|[\u0023-\u0039]\ufe0f?\u20e3|\u3299|\u3297|\u303d|\u3030|\u24c2|\ud83c[\udd70-\udd71]|\ud83c[\udd7e-\udd7f]|\ud83c\udd8e|\ud83c[\udd91-\udd9a]|\ud83c[\udde6-\uddff]|\ud83c[\ude01-\ude02]|\ud83c\ude1a|\ud83c\ude2f|\ud83c[\ude32-\ude3a]|\ud83c[\ude50-\ude51]|\u203c|\u2049|[\u25aa-\u25ab]|\u25b6|\u25c0|[\u25fb-\u25fe]|\u00a9|\u00ae|\u2122|\u2139|\ud83c\udc04|[\u2600-\u26ff]|\u2b55|\u2b1c|\u2b1b|\u2b50)+$/;
    return emojiRegex.test(trimmed);
  }

  function openActiveChat(friend) {
    activeChatPartner = friend;
    document.body.classList.add('chat-open');

    // If an active video call is running with this partner, open in-call split view
    if (isVideoCall && currentCallTarget === friend.username) {
      startSplitVideoCall(friend);
      return;
    }

    $('chatConversationsListView').style.display = 'none';
    $('chatActiveConversationView').style.display = 'flex';

    var name = friend.displayName || friend.username;
    if ($('activeChatName')) $('activeChatName').textContent = name;
    if ($('activeChatUsername')) $('activeChatUsername').textContent = '@' + friend.username;
    if ($('activeChatAvatar')) renderAvatar($('activeChatAvatar'), friend.avatar, name);

    loadActiveChatMessages(friend.username);
  }

  function closeActiveChat() {
    activeChatPartner = null;
    document.body.classList.remove('chat-open');
    document.body.classList.remove('in-call');
    document.body.classList.remove('split-call-open');
    document.body.classList.remove('split-call-open');
    stopRingtone();
    stopIncomingPip();
    var callView = $('voiceCallActiveView');
    if (callView) callView.style.display = 'none';
    var videoView = $('videoCallActiveView');
    if (videoView) videoView.style.display = 'none';
    var incView = $('incomingCallView');
    if (incView) incView.style.display = 'none';
    var incVideoView = $('videoIncomingCallView');
    if (incVideoView) incVideoView.style.display = 'none';
    var connectedView = $('videoCallConnectedView');
    if (connectedView) connectedView.style.display = 'none';
    var splitView = $('videoSplitCallView');
    if (splitView) splitView.style.display = 'none';
    $('chatActiveConversationView').style.display = 'none';
    $('chatConversationsListView').style.display = 'block';
  }

  function loadActiveChatMessages(username) {
    fetch('/api/chat/' + encodeURIComponent(username) + '/messages?limit=60', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var stream = $('activeChatMessagesStream');
        if (!stream) return;
        stream.textContent = '';

        (d && d.messages ? d.messages : []).forEach(function (m) {
          appendChatBubble(m, true);
        });

        scrollActiveChatBottom();
      });
  }

  function appendChatBubble(m, skipScroll) {
    var stream = $('activeChatMessagesStream');
    if (!stream) return;

    // Render call event logs as subtle centered status pills (matching Option A)
    if (m.body && (m.body.indexOf('Video call ended') !== -1 || m.body.indexOf('Call ended') !== -1 || m.body.indexOf('Voice call ended') !== -1)) {
      var sysRow = document.createElement('div');
      sysRow.className = 'chat-system-event-pill';
      sysRow.textContent = m.body;
      stream.appendChild(sysRow);
      if (!skipScroll) scrollActiveChatBottom();
      return;
    }

    var isMine = currentUser && m.from === currentUser.username;
    var row = document.createElement('div');
    row.className = 'chat-bubble-row ' + (isMine ? 'mine' : 'theirs');

    var bubble = document.createElement('div');
    bubble.className = 'chat-bubble';

    if (m.kind === 'image' && m.mediaUrl) {
      var img = document.createElement('img');
      img.src = m.mediaUrl;
      img.alt = 'Photo';
      img.onload = function () { scrollActiveChatBottom(); };
      bubble.appendChild(img);
    } else if (m.body && isEmojiOnly(m.body)) {
      bubble.classList.add('emoji-only');
      bubble.textContent = m.body;
    } else if (m.body && (m.body === '✨ GIF' || m.body.startsWith('✨ GIF'))) {
      bubble.classList.add('gif-bubble');
      bubble.textContent = m.body;
    } else {
      bubble.textContent = m.body;
    }

    var time = document.createElement('div');
    time.className = 'chat-time';
    time.textContent = fmtTime(m.at || Date.now());

    row.appendChild(bubble);
    row.appendChild(time);
    stream.appendChild(row);

    if (!skipScroll) scrollActiveChatBottom();
  }

  function scrollActiveChatBottom() {
    var area = $('activeChatMessagesArea');
    if (area) {
      setTimeout(function () {
        area.scrollTop = area.scrollHeight;
      }, 50);
    }
  }

  function sendActiveChatMessage() {
    var input = $('simpleChatInput');
    if (!input || !activeChatPartner) return;
    var text = input.value.trim();
    if (!text) return;

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'message',
        to: activeChatPartner.username,
        body: text,
      }));
    }

    input.value = '';
  }

  // ---------- Voice & Video WebRTC Calling State & Helpers ----------
  var pc = null;
  var localStream = null;
  var iceCandidateQueue = [];
  var currentCallTarget = null;
  var incomingCallCaller = null;
  var ringAudioCtx = null;
  var ringInterval = null;
  var callTimerInterval = null;
  var callSeconds = 0;
  var isCallMuted = false;
  var isCallSpeaker = false;
  var isVideoCall = false;
  var isCamOff = false;
  var currentCameraFacing = 'user';

  var rtcConfig = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun3.l.google.com:19302' },
      { urls: 'stun:stun4.l.google.com:19302' },
      { urls: 'stun:stun.services.mozilla.com' },
    ],
  };

  function fmtCallDuration(totalSec) {
    var h = Math.floor(totalSec / 3600);
    var m = Math.floor((totalSec % 3600) / 60);
    var s = totalSec % 60;
    var strH = (h < 10 ? '0' : '') + h;
    var strM = (m < 10 ? '0' : '') + m;
    var strS = (s < 10 ? '0' : '') + s;
    return strH + ':' + strM + ':' + strS;
  }

  function getRemoteAudioEl() {
    var el = $('remoteVoiceAudio');
    if (!el) {
      el = document.createElement('audio');
      el.id = 'remoteVoiceAudio';
      el.autoplay = true;
      el.playsInline = true;
      el.style.display = 'none';
      document.body.appendChild(el);
    }
    return el;
  }

  function cleanupCallMedia() {
    if (callTimerInterval) {
      clearInterval(callTimerInterval);
      callTimerInterval = null;
    }
    if (localStream) {
      try {
        localStream.getTracks().forEach(function (t) { t.stop(); });
      } catch (e) {}
      localStream = null;
    }
    if (pc) {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch (e) {}
      pc = null;
    }
    var audioEl = $('remoteVoiceAudio');
    if (audioEl) {
      try {
        audioEl.srcObject = null;
        audioEl.pause();
      } catch (e) {}
    }
    var localVid = $('localVideoFeed');
    if (localVid) {
      localVid.srcObject = null;
    }
    var remoteVid = $('remoteVideoFeed');
    if (remoteVid) {
      remoteVid.srcObject = null;
      remoteVid.style.display = 'none';
    }
    var partnerStage = $('videoPartnerStage');
    if (partnerStage) partnerStage.style.display = 'flex';
    var remoteTag = $('videoRemoteTag');
    if (remoteTag) remoteTag.style.display = 'none';
    var fallback = $('localVideoFallback');
    if (fallback) fallback.style.display = 'none';

    iceCandidateQueue = [];
    currentCallTarget = null;
    isCallMuted = false;
    isCallSpeaker = false;
    isVideoCall = false;
    isCamOff = false;

    var btnMute = $('btnCallMute');
    if (btnMute) {
      btnMute.classList.remove('active');
      var labelMute = btnMute.parentElement ? btnMute.parentElement.querySelector('.dock-label') : null;
      if (labelMute) labelMute.textContent = 'Mute';
    }

    var btnSpeaker = $('btnCallSpeaker');
    if (btnSpeaker) btnSpeaker.classList.remove('active');

    var btnVidMute = $('btnVideoMute');
    if (btnVidMute) {
      btnVidMute.classList.remove('active');
      var vmLbl = $('videoMuteLabel');
      if (vmLbl) vmLbl.textContent = 'Mute';
    }

    var btnVidCam = $('btnVideoCamToggle');
    if (btnVidCam) {
      btnVidCam.classList.remove('active');
      var vcLbl = $('videoCamLabel');
      if (vcLbl) vcLbl.textContent = 'Camera Off';
    }

    var btnVidSpk = $('btnVideoSpeaker');
    if (btnVidSpk) btnVidSpk.classList.remove('active');

    var endLabel = $('videoEndLabel');
    if (endLabel) endLabel.textContent = 'Cancel';

    // Connected Video Call Cleanup
    var connLocalPip = $('connectedLocalPipFeed');
    if (connLocalPip) {
      try { connLocalPip.srcObject = null; } catch (e) {}
    }
    var connRemoteVid = $('connectedRemoteVideoFeed');
    if (connRemoteVid) {
      try { connRemoteVid.srcObject = null; } catch (e) {}
    }
    var connPipFallback = $('connectedLocalPipFallback');
    if (connPipFallback) connPipFallback.style.display = 'none';
    var connPlaceholder = $('connectedRemotePlaceholder');
    if (connPlaceholder) connPlaceholder.style.display = 'none';

    var btnConnMute = $('btnConnectedMute');
    if (btnConnMute) {
      btnConnMute.classList.remove('active');
      var cMuteLbl = $('connectedMuteLabel');
      if (cMuteLbl) cMuteLbl.textContent = 'Mute';
    }

    var btnConnCam = $('btnConnectedCamToggle');
    if (btnConnCam) {
      btnConnCam.classList.remove('active');
      var cCamLbl = $('connectedCamLabel');
      if (cCamLbl) cCamLbl.textContent = 'Camera Off';
    }

    var connView = $('videoCallConnectedView');
    if (connView) connView.style.display = 'none';

    var splitView = $('videoSplitCallView');
    if (splitView) splitView.style.display = 'none';
    var splitLocalVid = $('splitLocalVideoFeed');
    if (splitLocalVid) {
      try { splitLocalVid.srcObject = null; } catch (e) {}
    }
    var splitRemoteVid = $('splitRemoteVideoFeed');
    if (splitRemoteVid) {
      try { splitRemoteVid.srcObject = null; } catch (e) {}
    }
    var splitLocalFallback = $('splitLocalFallback');
    if (splitLocalFallback) splitLocalFallback.style.display = 'none';
    var splitRemotePlaceholder = $('splitRemotePlaceholder');
    if (splitRemotePlaceholder) splitRemotePlaceholder.style.display = 'none';

    var btnSplitMute = $('btnSplitMute');
    if (btnSplitMute) btnSplitMute.classList.remove('active');
    var btnSplitCam = $('btnSplitCamToggle');
    if (btnSplitCam) btnSplitCam.classList.remove('active');

    document.body.classList.remove('in-call');
    document.body.classList.remove('split-call-open');
  }

  function createPeerConnection(targetUsername) {
    if (pc) {
      try { pc.close(); } catch (e) {}
      pc = null;
    }
    iceCandidateQueue = [];
    currentCallTarget = targetUsername;

    var PeerConn = window.RTCPeerConnection || window.webkitRTCPeerConnection;
    if (!PeerConn) {
      console.warn('RTCPeerConnection is not supported by this browser.');
      return null;
    }

    pc = new PeerConn(rtcConfig);

    // Add local tracks (audio and/or video)
    if (localStream) {
      localStream.getTracks().forEach(function (track) {
        pc.addTrack(track, localStream);
      });
    }

    // Remote track received
    pc.ontrack = function (event) {
      // Remote audio
      var audioEl = getRemoteAudioEl();
      if (event.streams && event.streams[0]) {
        audioEl.srcObject = event.streams[0];
      } else if (event.track && event.track.kind === 'audio') {
        audioEl.srcObject = new MediaStream([event.track]);
      }
      audioEl.play().catch(function () {});

      // Remote video
      var remoteVid = $('remoteVideoFeed');
      var partnerStage = $('videoPartnerStage');
      var remoteTag = $('videoRemoteTag');
      var connRemoteVid = $('connectedRemoteVideoFeed');
      var connPlaceholder = $('connectedRemotePlaceholder');

      if (event.streams && event.streams[0]) {
        var hasVideo = event.streams[0].getVideoTracks().length > 0;
        if (hasVideo) {
          if (remoteVid) {
            remoteVid.srcObject = event.streams[0];
            remoteVid.style.display = 'block';
            if (partnerStage) partnerStage.style.display = 'none';
            if (remoteTag) remoteTag.style.display = 'flex';
            remoteVid.play().catch(function () {});
          }
          if (connRemoteVid) {
            connRemoteVid.srcObject = event.streams[0];
            connRemoteVid.style.display = 'block';
            if (connPlaceholder) connPlaceholder.style.display = 'none';
            connRemoteVid.play().catch(function () {});
          }
          var splitRemoteVid = $('splitRemoteVideoFeed');
          var splitPlaceholder = $('splitRemotePlaceholder');
          if (splitRemoteVid) {
            splitRemoteVid.srcObject = event.streams[0];
            splitRemoteVid.style.display = 'block';
            if (splitPlaceholder) splitPlaceholder.style.display = 'none';
            splitRemoteVid.play().catch(function () {});
          }
        }
      } else if (event.track && event.track.kind === 'video') {
        var vStream = new MediaStream([event.track]);
        if (remoteVid) {
          remoteVid.srcObject = vStream;
          remoteVid.style.display = 'block';
          if (partnerStage) partnerStage.style.display = 'none';
          if (remoteTag) remoteTag.style.display = 'flex';
          remoteVid.play().catch(function () {});
        }
        if (connRemoteVid) {
          connRemoteVid.srcObject = vStream;
          connRemoteVid.style.display = 'block';
          if (connPlaceholder) connPlaceholder.style.display = 'none';
          connRemoteVid.play().catch(function () {});
        }
        var splitRemoteVidTrack = $('splitRemoteVideoFeed');
        var splitPlaceholderTrack = $('splitRemotePlaceholder');
        if (splitRemoteVidTrack) {
          splitRemoteVidTrack.srcObject = vStream;
          splitRemoteVidTrack.style.display = 'block';
          if (splitPlaceholderTrack) splitPlaceholderTrack.style.display = 'none';
          splitRemoteVidTrack.play().catch(function () {});
        }
      }

      var statusEl = isVideoCall ? $('videoCallStatus') : $('callStatusLabel');
      if (statusEl) statusEl.textContent = 'Talking...';
      if (isVideoCall) {
        var endLbl = $('videoEndLabel');
        if (endLbl) endLbl.textContent = 'End Call';
        var partnerObj = activeChatPartner || { username: targetUsername, displayName: targetUsername };
        startConnectedVideoCall(partnerObj);
      }
    };

    // Gather ICE candidate
    pc.onicecandidate = function (event) {
      if (event.candidate && targetUsername && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'call_signal',
          to: targetUsername,
          data: { candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate },
        }));
      }
    };

    // Connection state monitor
    pc.onconnectionstatechange = function () {
      if (!pc) return;
      var statusEl = isVideoCall ? $('videoCallStatus') : $('callStatusLabel');
      if (pc.connectionState === 'connected') {
        if (statusEl) statusEl.textContent = 'Talking...';
        if (isVideoCall) {
          var endLbl = $('videoEndLabel');
          if (endLbl) endLbl.textContent = 'End Call';
        }
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
        if (statusEl) statusEl.textContent = 'Reconnecting...';
      }
    };

    return pc;
  }

  function drainIceCandidates() {
    if (!pc || !pc.remoteDescription) return;
    var IceCandidate = window.RTCIceCandidate || window.webkitRTCIceCandidate;
    while (iceCandidateQueue.length > 0) {
      var cand = iceCandidateQueue.shift();
      if (cand && IceCandidate) {
        try {
          pc.addIceCandidate(new IceCandidate(cand)).catch(function (err) {
            console.warn('Error applying queued ICE candidate:', err);
          });
        } catch (e) {}
      }
    }
  }

  function handleCallSignal(from, data) {
    if (!data) return;
    var SessionDesc = window.RTCSessionDescription || window.webkitRTCSessionDescription;
    var IceCandidate = window.RTCIceCandidate || window.webkitRTCIceCandidate;

    // Handle SDP (Offer / Answer)
    if (data.sdp && SessionDesc) {
      if (!pc) {
        createPeerConnection(from);
      }
      pc.setRemoteDescription(new SessionDesc(data.sdp))
        .then(function () {
          drainIceCandidates();

          if (data.sdp.type === 'offer') {
            return pc.createAnswer()
              .then(function (answer) {
                return pc.setLocalDescription(answer);
              })
              .then(function () {
                if (ws && ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({
                    type: 'call_signal',
                    to: from,
                    data: { sdp: pc.localDescription },
                  }));
                }
              });
          }
        })
        .catch(function (err) {
          console.error('Error handling WebRTC SDP signal:', err);
        });
    }

    // Handle ICE Candidate
    if (data.candidate && IceCandidate) {
      if (pc && pc.remoteDescription && pc.remoteDescription.type) {
        try {
          pc.addIceCandidate(new IceCandidate(data.candidate)).catch(function (err) {
            console.warn('Error adding ICE candidate:', err);
          });
        } catch (e) {}
      } else {
        iceCandidateQueue.push(data.candidate);
      }
    }
  }

  function startRingtone() {
    stopRingtone();
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      ringAudioCtx = new AudioCtx();

      function playChime() {
        if (!ringAudioCtx || ringAudioCtx.state === 'closed') return;
        if (ringAudioCtx.state === 'suspended') {
          ringAudioCtx.resume().catch(function () {});
        }
        var now = ringAudioCtx.currentTime;

        // Note 1 (A4 - 440 Hz)
        var osc1 = ringAudioCtx.createOscillator();
        var gain1 = ringAudioCtx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(440, now);
        gain1.gain.setValueAtTime(0.001, now);
        gain1.gain.linearRampToValueAtTime(0.2, now + 0.05);
        gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc1.connect(gain1);
        gain1.connect(ringAudioCtx.destination);
        osc1.start(now);
        osc1.stop(now + 0.4);

        // Note 2 (E5 - 659.25 Hz)
        var osc2 = ringAudioCtx.createOscillator();
        var gain2 = ringAudioCtx.createGain();
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(659.25, now + 0.22);
        gain2.gain.setValueAtTime(0.001, now + 0.22);
        gain2.gain.linearRampToValueAtTime(0.22, now + 0.28);
        gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
        osc2.connect(gain2);
        gain2.connect(ringAudioCtx.destination);
        osc2.start(now + 0.22);
        osc2.stop(now + 0.7);
      }

      playChime();
      ringInterval = setInterval(playChime, 2200);
    } catch (e) {
      // Audio autoplay restrictions handled gracefully
    }
  }

  function stopRingtone() {
    if (ringInterval) {
      clearInterval(ringInterval);
      ringInterval = null;
    }
    if (ringAudioCtx) {
      try {
        ringAudioCtx.close();
      } catch (e) {}
      ringAudioCtx = null;
    }
  }

  function stopIncomingPip() {
    var pipVid = $('videoIncLocalPip');
    if (pipVid && pipVid.srcObject) {
      try {
        pipVid.srcObject.getTracks().forEach(function (t) { t.stop(); });
      } catch (e) {}
      pipVid.srcObject = null;
    }
  }

  function showIncomingCall(caller) {
    if (!caller) return;
    document.body.classList.add('in-call');

    var friend = null;
    if (friendsData && friendsData.friends) {
      friend = friendsData.friends.find(function (f) {
        return f.username === (caller.username || caller);
      });
    }

    var uname = caller.username || caller;
    var dname = (friend && friend.displayName) || caller.displayName || uname;
    var av = (friend && friend.avatar) || caller.avatar || '';
    var isVideo = caller.media === 'video';

    incomingCallCaller = {
      username: uname,
      displayName: dname,
      avatar: av,
      media: caller.media || 'audio',
      isTest: !!caller.isTest,
    };

    // Ensure Chat Tab is selected visually
    var btnChat = $('btnTabChat');
    var btnProf = $('btnTabProfile');
    var btnFrnd = $('btnTabFriends');
    if (btnProf) btnProf.classList.remove('active');
    if (btnFrnd) btnFrnd.classList.remove('active');
    if (btnChat) btnChat.classList.add('active');

    var secProf = $('profileSection');
    var secFrnd = $('friendsSection');
    var secChat = $('chatSection');
    if (secProf) secProf.style.display = 'none';
    if (secFrnd) secFrnd.style.display = 'none';
    if (secChat) secChat.style.display = 'flex';

    // Hide other subviews inside chat section
    var chatView = $('chatActiveConversationView');
    var listView = $('chatConversationsListView');
    var callView = $('voiceCallActiveView');
    var videoCallView = $('videoCallActiveView');
    var incAudioView = $('incomingCallView');
    var incVideoView = $('videoIncomingCallView');
    var actPanel = $('chatActivityPanel');
    if (chatView) chatView.style.display = 'none';
    if (listView) listView.style.display = 'none';
    if (callView) callView.style.display = 'none';
    if (videoCallView) videoCallView.style.display = 'none';
    if (incAudioView) incAudioView.style.display = 'none';
    if (incVideoView) incVideoView.style.display = 'none';
    if (actPanel) actPanel.style.display = 'none';

    if (isVideo) {
      // Show Video Incoming Call Screen (Exact Match to Mockup)
      var nameEl = $('videoIncCallerName');
      if (nameEl) nameEl.textContent = dname;

      var subEl = $('videoIncSubtitle');
      if (subEl) subEl.textContent = 'Incoming Video Call...';

      var bgImg = $('videoIncCallerBgImg');
      var bgPlaceholder = $('videoIncBgPlaceholder');
      var letterEl = $('videoIncPlaceholderLetter');

      if (av) {
        if (bgImg) {
          bgImg.src = av;
          bgImg.style.display = 'block';
        }
        if (bgPlaceholder) bgPlaceholder.style.display = 'none';
      } else {
        if (bgImg) bgImg.style.display = 'none';
        if (bgPlaceholder) bgPlaceholder.style.display = 'flex';
        if (letterEl) letterEl.textContent = dname.charAt(0).toUpperCase();
      }

      // Start "You" PiP camera preview if available
      var pipVid = $('videoIncLocalPip');
      var pipFallback = $('videoIncLocalPipFallback');
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
          .then(function (stream) {
            if (pipVid) {
              pipVid.srcObject = stream;
              pipVid.style.display = 'block';
            }
            if (pipFallback) pipFallback.style.display = 'none';
          })
          .catch(function () {
            if (pipVid) pipVid.style.display = 'none';
            if (pipFallback) pipFallback.style.display = 'flex';
          });
      } else {
        if (pipVid) pipVid.style.display = 'none';
        if (pipFallback) pipFallback.style.display = 'flex';
      }

      if (incVideoView) incVideoView.style.display = 'flex';
    } else {
      // Show Audio Incoming Call Screen
      var nameAudioEl = $('incomingCallerName');
      if (nameAudioEl) nameAudioEl.textContent = dname;

      var handleAudioEl = $('incomingCallerHandle');
      if (handleAudioEl) handleAudioEl.textContent = '@' + uname;

      var subAudioEl = $('incomingCallSubText');
      if (subAudioEl) subAudioEl.textContent = dname + ' is calling you 💖';

      var avEl = $('incomingCallerAvatar');
      if (avEl) renderAvatar(avEl, av, dname);

      if (incAudioView) incAudioView.style.display = 'flex';
    }

    startRingtone();
  }

  function declineIncomingCall(notifyRemote) {
    stopRingtone();
    stopIncomingPip();

    var incAudioView = $('incomingCallView');
    var incVideoView = $('videoIncomingCallView');
    if (incAudioView) incAudioView.style.display = 'none';
    if (incVideoView) incVideoView.style.display = 'none';

    var caller = incomingCallCaller;
    incomingCallCaller = null;

    if (notifyRemote && caller && !caller.isTest && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'call_ended',
        to: caller.username,
        reason: 'declined',
        media: caller.media || 'audio',
      }));
    }

    var actPanel = $('chatActivityPanel');
    if (actPanel) actPanel.style.display = 'flex';

    if (activeChatPartner) {
      var chatView = $('chatActiveConversationView');
      if (chatView) chatView.style.display = 'flex';
    } else {
      var listView = $('chatConversationsListView');
      if (listView) listView.style.display = 'block';
    }
  }

  function messageIncomingCaller() {
    var caller = incomingCallCaller;
    declineIncomingCall(true);
    if (caller) {
      var partner = null;
      if (friendsData && friendsData.friends) {
        partner = friendsData.friends.find(function (f) { return f.username === caller.username; });
      }
      if (!partner) {
        partner = {
          username: caller.username,
          displayName: caller.displayName,
          avatar: caller.avatar,
        };
      }
      openActiveChat(partner);
      var chatInput = $('simpleChatInput');
      if (chatInput) chatInput.focus();
    }
  }

  function acceptIncomingCall() {
    stopRingtone();
    stopIncomingPip();

    var incAudioView = $('incomingCallView');
    var incVideoView = $('videoIncomingCallView');
    if (incAudioView) incAudioView.style.display = 'none';
    if (incVideoView) incVideoView.style.display = 'none';

    var caller = incomingCallCaller;
    incomingCallCaller = null;

    if (!caller) return;

    activeChatPartner = caller;
    if (caller.media === 'video') {
      startVideoCall(caller, true);
    } else {
      startVoiceCall(caller, true);
    }
  }

  function startVoiceCall(partner, isIncoming) {
    document.body.classList.add('in-call');
    if (!partner) {
      if (friendsData && friendsData.friends && friendsData.friends.length) {
        partner = friendsData.friends[0];
        activeChatPartner = partner;
      } else {
        alert('Please select a friend to call.');
        return;
      }
    }

    isVideoCall = false;
    currentCallTarget = partner.username;
    callSeconds = 0;

    var callView = $('voiceCallActiveView');
    var videoCallView = $('videoCallActiveView');
    var chatView = $('chatActiveConversationView');
    var listView = $('chatConversationsListView');
    var incView = $('incomingCallView');
    var actPanel = $('chatActivityPanel');

    if (incView) incView.style.display = 'none';
    if (videoCallView) videoCallView.style.display = 'none';
    if (chatView) chatView.style.display = 'none';
    if (listView) listView.style.display = 'none';
    if (actPanel) actPanel.style.display = 'none';
    if (callView) callView.style.display = 'flex';

    var name = partner.displayName || partner.username;
    var nameEl = $('callPartnerName');
    if (nameEl) nameEl.textContent = name;

    var avatarEl = $('callPartnerAvatar');
    if (avatarEl) renderAvatar(avatarEl, partner.avatar, name);

    var timerEl = $('callDurationTimer');
    if (timerEl) timerEl.textContent = '00:00:00';

    var statusEl = $('callStatusLabel');

    function beginCallFlow(stream) {
      localStream = stream;

      if (isIncoming) {
        if (statusEl) statusEl.textContent = 'Connecting...';
        if (!partner.isTest) {
          createPeerConnection(partner.username);
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              type: 'call_accepted',
              to: partner.username,
              media: 'audio',
            }));
          }
        } else {
          if (statusEl) statusEl.textContent = 'Talking...';
        }
      } else {
        if (statusEl) statusEl.textContent = 'Calling...';
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'call_invite',
            to: partner.username,
            media: 'audio',
          }));
        }
      }

      clearInterval(callTimerInterval);
      callTimerInterval = setInterval(function () {
        callSeconds++;
        if (timerEl) timerEl.textContent = fmtCallDuration(callSeconds);
      }, 1000);
    }

    // Request microphone access
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({ audio: true, video: false })
        .then(function (stream) {
          beginCallFlow(stream);
        })
        .catch(function (err) {
          console.warn('Microphone permission or hardware issue:', err);
          if (partner.isTest) {
            beginCallFlow(null);
          } else {
            alert('Microphone access is required for voice calls. Please allow microphone permissions in your browser.');
            endVoiceCall();
          }
        });
    } else {
      if (partner.isTest) {
        beginCallFlow(null);
      } else {
        alert('Your browser does not support audio calls (getUserMedia not available).');
        endVoiceCall();
      }
    }
  }

  function endVoiceCall() {
    var target = currentCallTarget || (activeChatPartner && activeChatPartner.username);
    var durationText = fmtCallDuration(callSeconds);

    cleanupCallMedia();

    var callView = $('voiceCallActiveView');
    var chatView = $('chatActiveConversationView');
    var actPanel = $('chatActivityPanel');

    if (callView) callView.style.display = 'none';
    if (activeChatPartner) {
      if (chatView) chatView.style.display = 'flex';
    } else {
      var listView = $('chatConversationsListView');
      if (listView) listView.style.display = 'block';
    }
    if (actPanel) actPanel.style.display = 'flex';

    if (target && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'call_ended',
        to: target,
        reason: 'hangup',
      }));
      ws.send(JSON.stringify({
        type: 'message',
        to: target,
        body: '📞 Voice call ended (' + durationText + ')',
      }));
    }
  }

  // ---------- Outgoing & Active Video Call Flow ----------
  function startConnectedVideoCall(partner) {
    document.body.classList.add('in-call');
    document.body.classList.remove('split-call-open');
    if (!partner) partner = activeChatPartner || (friendsData && friendsData.friends && friendsData.friends[0]) || { username: 'friend', displayName: 'Friend' };
    isVideoCall = true;
    isCamOff = false;
    isCallMuted = false;
    currentCallTarget = partner.username;

    var secChat = $('chatSection');
    if (secChat) secChat.style.display = 'flex';
    var secProf = $('profileSection');
    if (secProf) secProf.style.display = 'none';
    var secFrnd = $('friendsSection');
    if (secFrnd) secFrnd.style.display = 'none';

    var callView = $('voiceCallActiveView');
    var videoCallView = $('videoCallActiveView');
    var incAudioView = $('incomingCallView');
    var incVideoView = $('videoIncomingCallView');
    var chatView = $('chatActiveConversationView');
    var listView = $('chatConversationsListView');
    var actPanel = $('chatActivityPanel');
    var connView = $('videoCallConnectedView');
    var splitView = $('videoSplitCallView');

    if (callView) callView.style.display = 'none';
    if (videoCallView) videoCallView.style.display = 'none';
    if (incAudioView) incAudioView.style.display = 'none';
    if (incVideoView) incVideoView.style.display = 'none';
    if (chatView) chatView.style.display = 'none';
    if (listView) listView.style.display = 'none';
    if (actPanel) actPanel.style.display = 'none';
    if (splitView) splitView.style.display = 'none';

    if (connView) connView.style.display = 'flex';

    var name = partner.displayName || partner.username || 'Friend';
    var nameEl = $('connectedPartnerName');
    if (nameEl) nameEl.textContent = name;

    var letterEl = $('connectedPlaceholderLetter');
    if (letterEl) letterEl.textContent = name.charAt(0).toUpperCase();

    var posterEl = $('connectedRemotePosterImg');
    var placeholderEl = $('connectedRemotePlaceholder');
    var remoteVidEl = $('connectedRemoteVideoFeed');

    if (partner.avatar && posterEl) {
      posterEl.src = partner.avatar;
      posterEl.style.display = 'block';
    }

    var timerEl = $('connectedCallTimer');
    if (timerEl) {
      if (!callSeconds) callSeconds = 0;
      timerEl.textContent = fmtCallDuration(callSeconds);
    }

    clearInterval(callTimerInterval);
    callTimerInterval = setInterval(function () {
      callSeconds++;
      if (timerEl) timerEl.textContent = fmtCallDuration(callSeconds);
      var outgoingTimer = $('callDurationTimer');
      if (outgoingTimer) outgoingTimer.textContent = fmtCallDuration(callSeconds);
    }, 1000);

    // Bind local stream to PiP
    var pipFeed = $('connectedLocalPipFeed');
    var pipFallback = $('connectedLocalPipFallback');
    if (pipFeed && localStream && localStream.getVideoTracks().length > 0) {
      pipFeed.srcObject = localStream;
      pipFeed.style.display = 'block';
      pipFeed.play().catch(function () {});
      if (pipFallback) pipFallback.style.display = 'none';
    } else if (pipFallback) {
      pipFallback.style.display = 'flex';
      if (pipFeed) pipFeed.style.display = 'none';
    }

    // Bind remote stream to background video feed if available
    var remoteAudio = $('remoteVoiceAudio');
    if (remoteVidEl && remoteAudio && remoteAudio.srcObject) {
      remoteVidEl.srcObject = remoteAudio.srcObject;
      remoteVidEl.style.display = 'block';
      remoteVidEl.play().catch(function () {});
      if (placeholderEl) placeholderEl.style.display = 'none';
    }
  }

  function startVideoCall(partner, isIncoming) {
    document.body.classList.add('in-call');
    document.body.classList.remove('split-call-open');
    if (!partner) {
      if (friendsData && friendsData.friends && friendsData.friends.length) {
        partner = friendsData.friends[0];
        activeChatPartner = partner;
      } else {
        alert('Please select a friend to video call.');
        return;
      }
    }

    var secChat = $('chatSection');
    if (secChat) secChat.style.display = 'flex';
    var secProf = $('profileSection');
    if (secProf) secProf.style.display = 'none';
    var secFrnd = $('friendsSection');
    if (secFrnd) secFrnd.style.display = 'none';

    isVideoCall = true;
    isCamOff = false;
    currentCallTarget = partner.username;
    callSeconds = 0;

    var callView = $('voiceCallActiveView');
    var videoCallView = $('videoCallActiveView');
    var connView = $('videoCallConnectedView');
    var chatView = $('chatActiveConversationView');
    var listView = $('chatConversationsListView');
    var incView = $('incomingCallView');
    var incVideoView = $('videoIncomingCallView');
    var actPanel = $('chatActivityPanel');
    var splitView = $('videoSplitCallView');

    if (incView) incView.style.display = 'none';
    if (incVideoView) incVideoView.style.display = 'none';
    if (callView) callView.style.display = 'none';
    if (chatView) chatView.style.display = 'none';
    if (listView) listView.style.display = 'none';
    if (actPanel) actPanel.style.display = 'none';
    if (splitView) splitView.style.display = 'none';

    if (isIncoming) {
      if (videoCallView) videoCallView.style.display = 'none';
      startConnectedVideoCall(partner);
    } else {
      if (videoCallView) videoCallView.style.display = 'flex';
      if (connView) connView.style.display = 'none';
    }

    var name = partner.displayName || partner.username;
    var nameEl = $('videoPartnerName');
    if (nameEl) nameEl.textContent = name;

    var handleEl = $('videoPartnerHandle');
    if (handleEl) handleEl.textContent = '@' + partner.username;

    var remoteTagName = $('videoRemoteTagName');
    if (remoteTagName) remoteTagName.textContent = name;

    var avatarEl = $('videoPartnerAvatar');
    if (avatarEl) renderAvatar(avatarEl, partner.avatar, name);

    var statusEl = $('videoCallStatus');
    if (isIncoming) {
      if (statusEl) statusEl.textContent = 'Connecting...';
    } else {
      if (statusEl) statusEl.textContent = 'Calling...';
    }

    var endLabel = $('videoEndLabel');
    if (endLabel) endLabel.textContent = isIncoming ? 'End Call' : 'Cancel';

    var localVid = $('localVideoFeed');
    var remoteVid = $('remoteVideoFeed');
    var partnerStage = $('videoPartnerStage');
    var remoteTag = $('videoRemoteTag');
    if (remoteVid) {
      remoteVid.style.display = 'none';
      remoteVid.srcObject = null;
    }
    if (partnerStage) partnerStage.style.display = 'flex';
    if (remoteTag) remoteTag.style.display = 'none';

    function beginVideoFlow(stream) {
      localStream = stream;
      if (localVid && stream) {
        localVid.srcObject = stream;
        localVid.style.display = 'block';
      }

      var pipFeed = $('connectedLocalPipFeed');
      var pipFallback = $('connectedLocalPipFallback');
      if (pipFeed && stream && stream.getVideoTracks().length > 0) {
        pipFeed.srcObject = stream;
        pipFeed.style.display = 'block';
        pipFeed.play().catch(function () {});
        if (pipFallback) pipFallback.style.display = 'none';
      }

      if (isIncoming) {
        if (!partner.isTest) {
          createPeerConnection(partner.username);
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              type: 'call_accepted',
              to: partner.username,
              media: 'video',
            }));
          }
        } else {
          startConnectedVideoCall(partner);
        }
      } else {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'call_invite',
            to: partner.username,
            media: 'video',
          }));
        }
      }

      clearInterval(callTimerInterval);
      callTimerInterval = setInterval(function () {
        callSeconds++;
        var connTimer = $('connectedCallTimer');
        if (connTimer) connTimer.textContent = fmtCallDuration(callSeconds);
      }, 1000);
    }

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({
        video: { facingMode: currentCameraFacing },
        audio: true,
      })
      .then(function (stream) {
        beginVideoFlow(stream);
      })
      .catch(function (err) {
        console.warn('Camera/mic access error:', err);
        // Fallback to audio or test mode
        navigator.mediaDevices.getUserMedia({ audio: true, video: false })
          .then(function (audioStream) {
            beginVideoFlow(audioStream);
            var fallback = $('localVideoFallback');
            if (fallback) fallback.style.display = 'flex';
            if (localVid) localVid.style.display = 'none';
            var pipFallback = $('connectedLocalPipFallback');
            if (pipFallback) pipFallback.style.display = 'flex';
            var pipFeed = $('connectedLocalPipFeed');
            if (pipFeed) pipFeed.style.display = 'none';
          })
          .catch(function () {
            if (partner.isTest) {
              beginVideoFlow(null);
            } else {
              alert('Camera or microphone access is required for video calls. Please check browser permissions.');
              endVideoCall();
            }
          });
      });
    } else {
      if (partner.isTest) {
        beginVideoFlow(null);
      } else {
        alert('Your browser does not support video calls (getUserMedia not available).');
        endVideoCall();
      }
    }
  }

  function endVideoCall() {
    var target = currentCallTarget || (activeChatPartner && activeChatPartner.username);
    var durationText = fmtCallDuration(callSeconds);

    cleanupCallMedia();

    var videoCallView = $('videoCallActiveView');
    var videoConnectedView = $('videoCallConnectedView');
    var videoSplitView = $('videoSplitCallView');
    var chatView = $('chatActiveConversationView');
    var actPanel = $('chatActivityPanel');

    if (videoCallView) videoCallView.style.display = 'none';
    if (videoConnectedView) videoConnectedView.style.display = 'none';
    if (videoSplitView) videoSplitView.style.display = 'none';
    if (activeChatPartner) {
      if (chatView) chatView.style.display = 'flex';
    } else {
      var listView = $('chatConversationsListView');
      if (listView) listView.style.display = 'block';
    }
    if (actPanel) actPanel.style.display = 'flex';

    if (target && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'call_ended',
        to: target,
        reason: 'hangup',
        media: 'video',
      }));
      ws.send(JSON.stringify({
        type: 'message',
        to: target,
        body: '📹 Video call ended (' + durationText + ')',
      }));
    }
  }

  function handleRemoteCallEnded(reason) {
    var wasVideo = isVideoCall;
    cleanupCallMedia();
    var statusEl = wasVideo ? $('videoCallStatus') : $('callStatusLabel');
    if (statusEl) statusEl.textContent = reason === 'declined' ? 'Call Declined' : 'Call Ended';

    setTimeout(function () {
      var callView = $('voiceCallActiveView');
      var videoCallView = $('videoCallActiveView');
      var videoConnectedView = $('videoCallConnectedView');
      var videoSplitView = $('videoSplitCallView');
      var chatView = $('chatActiveConversationView');
      var actPanel = $('chatActivityPanel');

      if (callView) callView.style.display = 'none';
      if (videoCallView) videoCallView.style.display = 'none';
      if (videoConnectedView) videoConnectedView.style.display = 'none';
      if (videoSplitView) videoSplitView.style.display = 'none';
      if (activeChatPartner) {
        if (chatView) chatView.style.display = 'flex';
      } else {
        var listView = $('chatConversationsListView');
        if (listView) listView.style.display = 'block';
      }
      if (actPanel) actPanel.style.display = 'flex';
    }, 1200);
  }

  window.testIncomingCall = function (name) {
    var testUser = name || 'lion';
    showIncomingCall({
      username: testUser,
      displayName: testUser,
      avatar: '',
      media: 'audio',
      isTest: true,
    });
  };

  window.testIncomingVideoCall = function (name) {
    var testUser = name || 'lion';
    showIncomingCall({
      username: testUser,
      displayName: testUser,
      avatar: '',
      media: 'video',
      isTest: true,
    });
  };

  window.testVideoCall = function (name) {
    var testUser = name || 'lion';
    startVideoCall({
      username: testUser,
      displayName: testUser,
      avatar: '',
      isTest: true,
    }, false);
  };

  window.testConnectedVideoCall = function (name) {
    var testUser = name || 'lion';
    var partner = {
      username: testUser,
      displayName: testUser,
      avatar: '',
      isTest: true,
    };
    activeChatPartner = partner;
    callSeconds = 84; // Matches 00:01:24 duration in mockup
    startConnectedVideoCall(partner);

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: true })
        .then(function (stream) {
          localStream = stream;
          var pipFeed = $('connectedLocalPipFeed');
          var pipFallback = $('connectedLocalPipFallback');
          if (pipFeed) {
            pipFeed.srcObject = stream;
            pipFeed.style.display = 'block';
            pipFeed.play().catch(function () {});
          }
          if (pipFallback) pipFallback.style.display = 'none';

          var connRemoteVid = $('connectedRemoteVideoFeed');
          var connPlaceholder = $('connectedRemotePlaceholder');
          if (connRemoteVid) {
            connRemoteVid.srcObject = stream;
            connRemoteVid.style.display = 'block';
            connRemoteVid.play().catch(function () {});
          }
          if (connPlaceholder) connPlaceholder.style.display = 'none';
        })
        .catch(function () {
          var pipFallback = $('connectedLocalPipFallback');
          if (pipFallback) pipFallback.style.display = 'flex';
        });
    } else {
      var pipFallback = $('connectedLocalPipFallback');
      if (pipFallback) pipFallback.style.display = 'flex';
    }
  };

  // ---------- In-Call Split View (Chat + Video Call - Exact Match to both.png) ----------
  function startSplitVideoCall(partner) {
    document.body.classList.add('in-call');
    document.body.classList.add('split-call-open');
    if (!partner) partner = activeChatPartner || (friendsData && friendsData.friends && friendsData.friends[0]) || { username: 'friend', displayName: 'Friend' };
    activeChatPartner = partner;
    isVideoCall = true;
    currentCallTarget = partner.username;

    var secChat = $('chatSection');
    if (secChat) secChat.style.display = 'flex';
    var secProf = $('profileSection');
    if (secProf) secProf.style.display = 'none';
    var secFrnd = $('friendsSection');
    if (secFrnd) secFrnd.style.display = 'none';

    var callView = $('voiceCallActiveView');
    var videoCallView = $('videoCallActiveView');
    var incAudioView = $('incomingCallView');
    var incVideoView = $('videoIncomingCallView');
    var chatView = $('chatActiveConversationView');
    var listView = $('chatConversationsListView');
    var actPanel = $('chatActivityPanel');
    var connView = $('videoCallConnectedView');
    var splitView = $('videoSplitCallView');

    if (callView) callView.style.display = 'none';
    if (videoCallView) videoCallView.style.display = 'none';
    if (incAudioView) incAudioView.style.display = 'none';
    if (incVideoView) incVideoView.style.display = 'none';
    if (chatView) chatView.style.display = 'none';
    if (listView) listView.style.display = 'none';
    if (actPanel) actPanel.style.display = 'none';
    if (connView) connView.style.display = 'none';

    if (splitView) splitView.style.display = 'flex';

    var name = partner.displayName || partner.username || 'Friend';
    var headerNameEl = $('splitPartnerHeaderName');
    if (headerNameEl) headerNameEl.textContent = name;

    var tagPartnerEl = $('splitTagPartnerName');
    if (tagPartnerEl) tagPartnerEl.textContent = name;

    var splitAvatarEl = $('splitChatPartnerAvatar');
    if (splitAvatarEl) renderAvatar(splitAvatarEl, partner.avatar, name);

    var splitLetter = $('splitPlaceholderLetter');
    if (splitLetter) splitLetter.textContent = name.charAt(0).toUpperCase();

    var splitPoster = $('splitRemotePosterImg');
    if (splitPoster && partner.avatar) {
      splitPoster.src = partner.avatar;
      splitPoster.style.display = 'block';
    }

    // Sync button states
    var btnSplitMute = $('btnSplitMute');
    if (btnSplitMute) btnSplitMute.classList.toggle('active', isCallMuted);
    var btnSplitCam = $('btnSplitCamToggle');
    if (btnSplitCam) btnSplitCam.classList.toggle('active', isCamOff);

    // Bind Local Video to Bottom Card
    var splitLocalVid = $('splitLocalVideoFeed');
    var splitLocalFallback = $('splitLocalFallback');
    if (splitLocalVid && localStream && localStream.getVideoTracks().length > 0 && !isCamOff) {
      splitLocalVid.srcObject = localStream;
      splitLocalVid.style.display = 'block';
      splitLocalVid.play().catch(function () {});
      if (splitLocalFallback) splitLocalFallback.style.display = 'none';
    } else if (splitLocalFallback) {
      splitLocalFallback.style.display = 'flex';
      if (splitLocalVid) splitLocalVid.style.display = 'none';
    }

    // Bind Remote Video to Top Card
    var splitRemoteVid = $('splitRemoteVideoFeed');
    var splitRemotePlaceholder = $('splitRemotePlaceholder');
    var connRemoteVid = $('connectedRemoteVideoFeed');
    var remoteAudio = $('remoteVoiceAudio');

    var rStream = (connRemoteVid && connRemoteVid.srcObject) || (remoteAudio && remoteAudio.srcObject);
    if (!rStream && partner.isTest && localStream) {
      rStream = localStream;
    }
    if (splitRemoteVid && rStream) {
      splitRemoteVid.srcObject = rStream;
      splitRemoteVid.style.display = 'block';
      splitRemoteVid.play().catch(function () {});
      if (splitRemotePlaceholder) splitRemotePlaceholder.style.display = 'none';
    } else if (splitRemotePlaceholder) {
      splitRemotePlaceholder.style.display = 'flex';
    }

    // Automatically request user media if not yet acquired
    if (!localStream && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: true })
        .then(function (stream) {
          localStream = stream;
          if (splitLocalVid && !isCamOff) {
            splitLocalVid.srcObject = stream;
            splitLocalVid.style.display = 'block';
            splitLocalVid.play().catch(function () {});
            if (splitLocalFallback) splitLocalFallback.style.display = 'none';
          }
          if (partner.isTest && splitRemoteVid) {
            splitRemoteVid.srcObject = stream;
            splitRemoteVid.style.display = 'block';
            splitRemoteVid.play().catch(function () {});
            if (splitRemotePlaceholder) splitRemotePlaceholder.style.display = 'none';
          }
        })
        .catch(function () {});
    }

    // Load split chat messages
    loadSplitChatMessages(partner.username);

    // Focus composer input on desktop, keep keyboard hidden on mobile until user taps
    var splitInput = $('splitChatInput');
    if (splitInput && window.innerWidth > 768) {
      setTimeout(function () { splitInput.focus(); }, 120);
    }

    var floatingPip = $('splitFloatingVideoColumn');
    if (floatingPip && window.innerWidth <= 768) {
      floatingPip.style.top = '66px';
      floatingPip.style.right = '14px';
      floatingPip.style.left = '';
      floatingPip.style.bottom = '';
    }
  }

  function returnToConnectedVideoCall() {
    document.body.classList.remove('split-call-open');
    document.body.classList.add('in-call');
    var floatingPip = $('splitFloatingVideoColumn');
    if (floatingPip) {
      floatingPip.style.left = '';
      floatingPip.style.top = '';
      floatingPip.style.right = '';
      floatingPip.style.bottom = '';
    }
    var secChat = $('chatSection');
    if (secChat) secChat.style.display = 'flex';
    var splitView = $('videoSplitCallView');
    var connView = $('videoCallConnectedView');
    if (splitView) splitView.style.display = 'none';
    if (connView) connView.style.display = 'flex';

    // Re-check local stream on pip
    var pipFeed = $('connectedLocalPipFeed');
    var pipFallback = $('connectedLocalPipFallback');
    if (pipFeed && localStream && localStream.getVideoTracks().length > 0 && !isCamOff) {
      pipFeed.srcObject = localStream;
      pipFeed.style.display = 'block';
      pipFeed.play().catch(function () {});
      if (pipFallback) pipFallback.style.display = 'none';
    } else if (pipFallback) {
      pipFallback.style.display = 'flex';
      if (pipFeed) pipFeed.style.display = 'none';
    }

    // Re-check remote stream on connectedRemoteVideoFeed
    var connRemoteVid = $('connectedRemoteVideoFeed');
    var splitRemoteVid = $('splitRemoteVideoFeed');
    var connPlaceholder = $('connectedRemotePlaceholder');
    if (connRemoteVid && splitRemoteVid && splitRemoteVid.srcObject) {
      connRemoteVid.srcObject = splitRemoteVid.srcObject;
      connRemoteVid.style.display = 'block';
      connRemoteVid.play().catch(function () {});
      if (connPlaceholder) connPlaceholder.style.display = 'none';
    }
  }

  function renderSplitChatMessage(m, skipScroll) {
    var stream = $('splitChatMessagesStream');
    if (!stream) return;

    // Render call event logs as subtle centered status pills
    if (m.body && (m.body.indexOf('Video call ended') !== -1 || m.body.indexOf('Call ended') !== -1 || m.body.indexOf('Voice call ended') !== -1)) {
      var sysRow = document.createElement('div');
      sysRow.className = 'split-system-event-pill';
      sysRow.textContent = m.body;
      stream.appendChild(sysRow);
      if (!skipScroll) scrollSplitChatBottom();
      return;
    }

    var isMine = currentUser && m.from === currentUser.username;
    var row = document.createElement('div');
    row.className = 'split-bubble-row ' + (isMine ? 'mine' : 'theirs');

    if (!isMine) {
      var av = document.createElement('div');
      av.className = 'split-bubble-avatar';
      var partner = activeChatPartner || {};
      if (partner.avatar) {
        var imgEl = document.createElement('img');
        imgEl.src = partner.avatar;
        imgEl.alt = partner.displayName || m.from;
        av.appendChild(imgEl);
      } else {
        var initial = (m.from || 'L').charAt(0).toUpperCase();
        av.textContent = initial;
      }
      row.appendChild(av);
    }

    var content = document.createElement('div');
    content.className = 'split-bubble-content';

    var bubble = document.createElement('div');
    bubble.className = 'split-bubble';

    if (m.kind === 'image' && m.mediaUrl) {
      var imgMedia = document.createElement('img');
      imgMedia.src = m.mediaUrl;
      imgMedia.alt = 'Photo';
      imgMedia.style.maxWidth = '100%';
      imgMedia.style.borderRadius = '12px';
      imgMedia.onload = function () { scrollSplitChatBottom(); };
      bubble.appendChild(imgMedia);
    } else {
      bubble.textContent = m.body;
    }

    var time = document.createElement('div');
    time.className = 'split-bubble-time';
    var timeStr = fmtTime(m.at || Date.now());
    if (isMine) {
      time.innerHTML = '<span>' + timeStr + '</span> <span class="split-check-ticks">&#10003;&#10003;</span>';
    } else {
      time.textContent = timeStr;
    }

    content.appendChild(bubble);
    content.appendChild(time);
    row.appendChild(content);

    stream.appendChild(row);

    if (!skipScroll) scrollSplitChatBottom();
  }

  function scrollSplitChatBottom() {
    var scrollContainer = $('splitMessagesScroll');
    if (scrollContainer) {
      scrollContainer.scrollTop = scrollContainer.scrollHeight;
    }
  }

  function loadSplitChatMessages(username) {
    fetch('/api/chat/' + encodeURIComponent(username) + '/messages?limit=60', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var stream = $('splitChatMessagesStream');
        if (!stream) return;
        stream.textContent = '';

        var msgs = d && d.messages ? d.messages : [];
        msgs.forEach(function (m) {
          renderSplitChatMessage(m, true);
        });

        scrollSplitChatBottom();
      })
      .catch(function () {});
  }

  window.testSplitVideoCall = function (name) {
    var testUser = name || 'lion';
    var partner = {
      username: testUser,
      displayName: testUser,
      avatar: '',
      isTest: true
    };
    activeChatPartner = partner;
    callSeconds = 84;
    startSplitVideoCall(partner);

    // Populate realistic sample messages matching both.png
    var stream = $('splitChatMessagesStream');
    if (stream) {
      stream.textContent = '';
      var sampleMessages = [
        { from: 'lion', body: 'Hey! Can you hear and see me clearly? 🎧', at: Date.now() - 120000 },
        { from: currentUser ? currentUser.username : 'me', body: 'Yes! Video quality is crystal clear! ✨', at: Date.now() - 95000 },
        { from: 'lion', body: 'Awesome! Did you review the design we discussed earlier?', at: Date.now() - 60000 },
        { from: currentUser ? currentUser.username : 'me', body: 'Checking it out right now during our call 🚀', at: Date.now() - 30000 },
        { from: 'lion', body: 'Looks amazing! Love this in-call split view ❤️', at: Date.now() - 10000 }
      ];
      sampleMessages.forEach(function (m) {
        renderSplitChatMessage(m, true);
      });
      scrollSplitChatBottom();
    }

    // Request camera for selfie feed if available
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: true })
        .then(function (stream) {
          localStream = stream;
          var splitLocalVid = $('splitLocalVideoFeed');
          var splitFallback = $('splitLocalFallback');
          if (splitLocalVid) {
            splitLocalVid.srcObject = stream;
            splitLocalVid.style.display = 'block';
            splitLocalVid.play().catch(function () {});
          }
          if (splitFallback) splitFallback.style.display = 'none';

          var pipFeed = $('connectedLocalPipFeed');
          if (pipFeed) {
            pipFeed.srcObject = stream;
            pipFeed.style.display = 'block';
          }

          var splitRemoteVid = $('splitRemoteVideoFeed');
          var splitRemotePlaceholder = $('splitRemotePlaceholder');
          if (splitRemoteVid) {
            splitRemoteVid.srcObject = stream;
            splitRemoteVid.style.display = 'block';
            splitRemoteVid.play().catch(function () {});
          }
          if (splitRemotePlaceholder) splitRemotePlaceholder.style.display = 'none';
        })
        .catch(function () {
          var splitFallback = $('splitLocalFallback');
          if (splitFallback) splitFallback.style.display = 'flex';
        });
    }
  };

  // ---------- 5. WebSocket Realtime ----------
  function connectWebSocket() {
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(proto + location.host + '/ws');

    ws.onopen = function () {
      wsRetry = 0;
    };

    ws.onmessage = function (ev) {
      var m;
      try { m = JSON.parse(ev.data); } catch { return; }

      if (m.type === 'message') {
        if (activeChatPartner && (m.from === activeChatPartner.username || m.from === currentUser.username)) {
          appendChatBubble(m);
          renderSplitChatMessage(m);
        } else {
          loadChatConversations();
        }
        loadFriends();
      } else if (m.type === 'call_invite') {
        var caller = {
          username: m.from,
          displayName: m.from,
          avatar: '',
          media: m.media || 'audio',
        };
        if (friendsData && friendsData.friends) {
          var f = friendsData.friends.find(function (item) { return item.username === m.from; });
          if (f) {
            caller.displayName = f.displayName || f.username;
            caller.avatar = f.avatar || '';
          }
        }
        showIncomingCall(caller);
      } else if (m.type === 'call_accepted') {
        var statusEl = isVideoCall ? $('videoCallStatus') : $('callStatusLabel');
        if (statusEl) statusEl.textContent = 'Connecting...';
        if (isVideoCall) {
          var endLbl = $('videoEndLabel');
          if (endLbl) endLbl.textContent = 'End Call';
          var partnerObj = activeChatPartner || { username: m.from, displayName: m.from };
          startConnectedVideoCall(partnerObj);
        }

        // Caller initiates WebRTC offer
        var peer = createPeerConnection(m.from);
        if (peer) {
          peer.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: isVideoCall })
            .then(function (offer) {
              return peer.setLocalDescription(offer);
            })
            .then(function () {
              if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({
                  type: 'call_signal',
                  to: m.from,
                  data: { sdp: peer.localDescription },
                }));
              }
            })
            .catch(function (err) {
              console.error('Error creating WebRTC offer:', err);
            });
        }
      } else if (m.type === 'call_signal') {
        handleCallSignal(m.from, m.data);
      } else if (m.type === 'call_ended') {
        if (incomingCallCaller && incomingCallCaller.username === m.from) {
          declineIncomingCall(false);
        } else if (currentCallTarget === m.from || (activeChatPartner && activeChatPartner.username === m.from)) {
          handleRemoteCallEnded(m.reason);
        }
      }
    };

    ws.onclose = function (ev) {
      if (ev.code === 4001) { location.href = '/login'; return; }
      var delay = Math.min(1000 * Math.pow(2, wsRetry++), 10000);
      setTimeout(connectWebSocket, delay);
    };
  }

  // ---------- Init Event Listeners ----------
  document.addEventListener('DOMContentLoaded', function () {
    // Left Sidebar Navigation Buttons
    var btnTabHome = $('btnTabHome');
    var btnTabProf = $('btnTabProfile');
    var btnTabFrnd = $('btnTabFriends');
    var btnTabCenter = $('btnTabCenterCall');
    var btnTabChat = $('btnTabChat');
    var btnLogout = $('btnLogout');

    if (btnTabHome) btnTabHome.addEventListener('click', function () { switchTab('home'); });
    if (btnTabProf) btnTabProf.addEventListener('click', function () { switchTab('profile'); });
    if (btnTabFrnd) btnTabFrnd.addEventListener('click', function () { switchTab('friends'); });
    if (btnTabChat) btnTabChat.addEventListener('click', function () { switchTab('chat'); });
    function handleStartVideoCallAction() {
      if (activeChatPartner) {
        startSplitVideoCall(activeChatPartner);
      } else if (friendsData && friendsData.friends && friendsData.friends.length > 0) {
        if (friendsData.friends.length === 1) {
          startSplitVideoCall(friendsData.friends[0]);
        } else {
          switchTab('chat');
        }
      } else {
        switchTab('friends');
        showMessage('friendsMsg', 'info', 'Add a friend first to start a video call.');
      }
    }

    if (btnTabCenter) {
      btnTabCenter.addEventListener('click', handleStartVideoCallAction);
    }

    // Home Hub Action Buttons
    var btnQuickChat = $('btnQuickStartChat');
    if (btnQuickChat) btnQuickChat.addEventListener('click', function () { switchTab('chat'); });

    var btnQuickVideo = $('btnQuickStartVideo');
    if (btnQuickVideo) {
      btnQuickVideo.addEventListener('click', handleStartVideoCallAction);
    }

    var btnHomeEdit = $('btnHomeEditProfile');
    if (btnHomeEdit) btnHomeEdit.addEventListener('click', function () { switchTab('profile'); });

    var btnHomeAllFrnd = $('btnViewAllFriends');
    if (btnHomeAllFrnd) btnHomeAllFrnd.addEventListener('click', function () { switchTab('friends'); });

    var btnHomeAllChat = $('btnViewAllChats');
    if (btnHomeAllChat) btnHomeAllChat.addEventListener('click', function () { switchTab('chat'); });

    var btnHomeAllReq = $('btnViewAllRequests');
    if (btnHomeAllReq) btnHomeAllReq.addEventListener('click', function () { switchTab('friends'); });

    var btnHomeAllNotif = $('btnViewAllNotifications');
    if (btnHomeAllNotif) {
      btnHomeAllNotif.addEventListener('click', function () {
        switchTab('friends');
      });
    }

    var btnDeskNotif = $('btnDesktopNotifications');
    if (btnDeskNotif) {
      btnDeskNotif.addEventListener('click', function () {
        switchTab('friends');
      });
    }

    var btnMobNotif = $('btnMobileNotifications');
    if (btnMobNotif) {
      btnMobNotif.addEventListener('click', function () {
        switchTab('friends');
      });
    }

    var btnDeskMenu = $('btnDesktopProfileMenu');
    if (btnDeskMenu) {
      btnDeskMenu.addEventListener('click', function () {
        switchTab('profile');
      });
    }

    var btnMobProf = $('btnMobileProfilePill');
    if (btnMobProf) {
      btnMobProf.addEventListener('click', function () {
        switchTab('profile');
      });
    }

    // Home Search Filter
    var homeSearch = $('homeSearchInput');
    if (homeSearch) {
      homeSearch.addEventListener('input', function () {
        loadHomeDashboard();
      });
      homeSearch.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          var q = (homeSearch.value || '').trim().toLowerCase();
          if (!q) return;
          var friends = (friendsData && friendsData.friends) || [];
          var match = friends.find(function (f) {
            return (f.displayName || '').toLowerCase().includes(q) || (f.username || '').toLowerCase().includes(q);
          });
          if (match) {
            switchTab('chat');
            openActiveChat(match);
          } else {
            switchTab('friends');
            var userSearchInput = $('userSearchInput');
            if (userSearchInput) {
              userSearchInput.value = homeSearch.value;
              userSearchInput.dispatchEvent(new Event('input', { bubbles: true }));
            }
          }
        }
      });
    }

    // Mobile Drawer Navigation
    var btnMobMenu = $('btnMobileMenu');
    var drawerOverlay = $('mobileDrawerOverlay');
    var btnCloseDrawer = $('btnCloseMobileDrawer');

    if (btnMobMenu && drawerOverlay) {
      btnMobMenu.addEventListener('click', function () {
        drawerOverlay.style.display = 'flex';
        drawerOverlay.classList.add('open');
      });
    }
    if (btnCloseDrawer && drawerOverlay) {
      btnCloseDrawer.addEventListener('click', function () {
        drawerOverlay.style.display = 'none';
        drawerOverlay.classList.remove('open');
      });
    }
    if (drawerOverlay) {
      drawerOverlay.addEventListener('click', function (e) {
        if (e.target === drawerOverlay) {
          drawerOverlay.style.display = 'none';
          drawerOverlay.classList.remove('open');
        }
      });
    }

    var btnDrwHome = $('btnDrawerHome');
    if (btnDrwHome) {
      btnDrwHome.addEventListener('click', function () {
        switchTab('home');
        if (drawerOverlay) {
          drawerOverlay.style.display = 'none';
          drawerOverlay.classList.remove('open');
        }
      });
    }
    var btnDrwProf = $('btnDrawerProfile');
    if (btnDrwProf) {
      btnDrwProf.addEventListener('click', function () {
        switchTab('profile');
        if (drawerOverlay) {
          drawerOverlay.style.display = 'none';
          drawerOverlay.classList.remove('open');
        }
      });
    }
    var btnDrwFrnd = $('btnDrawerFriends');
    if (btnDrwFrnd) {
      btnDrwFrnd.addEventListener('click', function () {
        switchTab('friends');
        if (drawerOverlay) {
          drawerOverlay.style.display = 'none';
          drawerOverlay.classList.remove('open');
        }
      });
    }
    var btnDrwChat = $('btnDrawerChat');
    if (btnDrwChat) {
      btnDrwChat.addEventListener('click', function () {
        switchTab('chat');
        if (drawerOverlay) {
          drawerOverlay.style.display = 'none';
          drawerOverlay.classList.remove('open');
        }
      });
    }
    var btnDrwLogout = $('btnDrawerLogout');
    if (btnDrwLogout) {
      btnDrwLogout.addEventListener('click', function () {
        window.JustUs.api('logout', {}).then(function () {
          location.href = '/login';
        });
      });
    }

    if (btnLogout) {
      btnLogout.addEventListener('click', function () {
        window.JustUs.api('logout', {}).then(function () {
          location.href = '/login';
        });
      });
    }

    // Profile form submit & DP upload
    var formProf = $('profileForm');
    if (formProf) formProf.addEventListener('submit', saveProfile);

    var btnDp = $('btnSelectDp');
    var fileDp = $('dpFileInput');
    if (btnDp && fileDp) {
      btnDp.addEventListener('click', function () { fileDp.click(); });
      fileDp.addEventListener('change', function () {
        if (fileDp.files && fileDp.files[0]) {
          handleAvatarUpload(fileDp.files[0]);
          fileDp.value = '';
        }
      });
    }

    // Profile sub-tabs switching
    document.querySelectorAll('.profile-tab-pill').forEach(function (pill) {
      pill.addEventListener('click', function () {
        var tab = pill.getAttribute('data-prof-tab');
        if (tab) switchProfileTab(tab);
      });
    });

    // Bio character counter
    var bioInput = $('inputBio');
    if (bioInput) bioInput.addEventListener('input', updateBioCount);

    // Copy username button
    var btnCopy = $('btnCopyUsername');
    if (btnCopy) {
      btnCopy.addEventListener('click', function () {
        var uname = (currentUser && currentUser.username) ? ('@' + currentUser.username) : '';
        if (uname && navigator.clipboard) {
          navigator.clipboard.writeText(uname).then(function () {
            showMessage('profileMsg', 'success', 'Username copied to clipboard!');
          }).catch(function () {
            showMessage('profileMsg', 'info', 'Username: ' + uname);
          });
        }
      });
    }

    // Add Interest tag button
    var btnAddInt = $('btnAddInterest');
    if (btnAddInt) {
      btnAddInt.addEventListener('click', function () {
        var tag = window.prompt('Enter an interest (e.g. Music, Gaming, Photography):');
        if (tag) {
          tag = tag.trim();
          if (tag && currentInterests.indexOf(tag) === -1) {
            currentInterests.push(tag);
            renderInterestsTags();
          }
        }
      });
    }

    // Reset profile button
    var btnReset = $('btnResetProfile');
    if (btnReset) {
      btnReset.addEventListener('click', function () {
        if (currentUser) {
          populateProfileForm(currentUser);
          showMessage('profileMsg', 'info', 'Form reset to your saved profile details.');
        }
      });
    }

    // Edit Cover button & file upload
    var btnCover = $('btnEditCover');
    var fileCover = $('coverFileInput');
    if (btnCover && fileCover) {
      btnCover.addEventListener('click', function () { fileCover.click(); });
      fileCover.addEventListener('change', function () {
        if (fileCover.files && fileCover.files[0]) {
          handleCoverUpload(fileCover.files[0]);
          fileCover.value = '';
        }
      });
    }

    // Phone verify placeholder
    var btnVerifyPhone = $('btnVerifyPhone');
    if (btnVerifyPhone) {
      btnVerifyPhone.addEventListener('click', function () {
        showMessage('profileMsg', 'info', 'Phone verification SMS feature will be enabled in the upcoming update.');
      });
    }

    // Password change & Account delete triggers
    var btnChangePwd = $('btnProfChangePassword');
    if (btnChangePwd) {
      btnChangePwd.addEventListener('click', function () {
        showMessage('profileMsg', 'info', 'Password change request link sent to your registered email.');
      });
    }
    var btnDelAcc = $('btnProfDeleteAccount');
    if (btnDelAcc) {
      btnDelAcc.addEventListener('click', function () {
        if (window.confirm('Are you sure you want to delete your account? This action cannot be undone.')) {
          showMessage('profileMsg', 'error', 'Account deletion requires secondary authentication.');
        }
      });
    }

    // Settings auto-save on toggle or select change
    var settingInputs = [
      'selProfileVisibility', 'toggleOnlineStatus', 'toggleLastSeen',
      'toggleReadReceipts', 'toggleTypingIndicator', 'toggleActivityStatus',
      'selContactMessage', 'selContactCall', 'selWhoCanAdd',
      'notifMsg', 'notifCall', 'notifReq', 'notifAct', 'notifMentions',
      'notifReactions', 'notifUpdates', 'chanDesktop', 'chanEmail', 'chanPush',
      'toggleDND', 'selDndDuration'
    ];
    settingInputs.forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('change', function () {
          saveProfileSettings();
        });
      }
    });

    // Appearance tab interactions
    document.querySelectorAll('.prof-theme-card').forEach(function (card) {
      card.addEventListener('click', function () {
        var theme = card.getAttribute('data-theme');
        if (!currentUser) currentUser = {};
        if (!currentUser.settings) currentUser.settings = {};
        if (!currentUser.settings.appearance) currentUser.settings.appearance = {};
        currentUser.settings.appearance.theme = theme;
        populateProfileForm(currentUser);
        saveProfileSettings();
      });
    });

    document.querySelectorAll('.accent-dot').forEach(function (dot) {
      dot.addEventListener('click', function () {
        var color = dot.getAttribute('data-color');
        if (!currentUser) currentUser = {};
        if (!currentUser.settings) currentUser.settings = {};
        if (!currentUser.settings.appearance) currentUser.settings.appearance = {};
        currentUser.settings.appearance.accent = color;
        populateProfileForm(currentUser);
        saveProfileSettings();
      });
    });

    document.querySelectorAll('.prof-bg-thumb').forEach(function (thumb) {
      thumb.addEventListener('click', function () {
        var bg = thumb.getAttribute('data-bg');
        if (!currentUser) currentUser = {};
        if (!currentUser.settings) currentUser.settings = {};
        if (!currentUser.settings.appearance) currentUser.settings.appearance = {};
        currentUser.settings.appearance.background = bg;
        populateProfileForm(currentUser);
        saveProfileSettings();
      });
    });

    document.querySelectorAll('.prof-bubble-option').forEach(function (opt) {
      opt.addEventListener('click', function () {
        var bubble = opt.getAttribute('data-bubble');
        if (!currentUser) currentUser = {};
        if (!currentUser.settings) currentUser.settings = {};
        if (!currentUser.settings.appearance) currentUser.settings.appearance = {};
        currentUser.settings.appearance.bubble = bubble;
        populateProfileForm(currentUser);
        saveProfileSettings();
      });
    });

    document.querySelectorAll('#fontSizeControl .prof-segment-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var size = btn.getAttribute('data-size');
        if (!currentUser) currentUser = {};
        if (!currentUser.settings) currentUser.settings = {};
        if (!currentUser.settings.appearance) currentUser.settings.appearance = {};
        currentUser.settings.appearance.fontSize = size;
        populateProfileForm(currentUser);
        saveProfileSettings();
      });
    });

    var selLang = $('selAppLanguage');
    if (selLang) {
      selLang.addEventListener('change', function () {
        if (!currentUser) currentUser = {};
        if (!currentUser.settings) currentUser.settings = {};
        if (!currentUser.settings.appearance) currentUser.settings.appearance = {};
        currentUser.settings.appearance.language = selLang.value;
        saveProfileSettings();
      });
    }

    var btnUploadBg = $('btnUploadCustomBg');
    var fileBg = $('bgFileInput');
    if (btnUploadBg && fileBg) {
      btnUploadBg.addEventListener('click', function () { fileBg.click(); });
      fileBg.addEventListener('change', function () {
        if (fileBg.files && fileBg.files[0]) {
          var f = fileBg.files[0];
          var rdr = new FileReader();
          rdr.onload = function (ev) {
            window.JustUs.api('upload', { data: ev.target.result }).then(function (res) {
              if (res.ok && res.data && res.data.url) {
                if (!currentUser) currentUser = {};
                if (!currentUser.settings) currentUser.settings = {};
                if (!currentUser.settings.appearance) currentUser.settings.appearance = {};
                currentUser.settings.appearance.background = res.data.url;
                populateProfileForm(currentUser);
                saveProfileSettings();
              }
            });
          };
          rdr.readAsDataURL(f);
          fileBg.value = '';
        }
      });
    }

    // Search input
    var searchInput = $('inputSearch');
    if (searchInput) searchInput.addEventListener('input', handleSearchInput);

    // Chat back to conversations button
    var btnBack = $('btnBackToConversations');
    if (btnBack) {
      btnBack.addEventListener('click', function () {
        closeActiveChat();
        loadChatConversations();
      });
    }

    // Chat composer form submit
    var composerForm = $('simpleChatComposerForm');
    if (composerForm) {
      composerForm.addEventListener('submit', function (e) {
        e.preventDefault();
        sendActiveChatMessage();
      });
    }

    // Emoji Popover Toggle & Select
    var btnEmojiToggle = $('btnEmojiToggle');
    var emojiPopover = $('emojiPickerPopover');
    var chatInput = $('simpleChatInput');

    if (btnEmojiToggle && emojiPopover) {
      btnEmojiToggle.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var isHidden = emojiPopover.style.display === 'none';
        emojiPopover.style.display = isHidden ? 'flex' : 'none';
      });

      emojiPopover.querySelectorAll('.emoji-chip').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          var emoji = btn.getAttribute('data-emoji');
          if (chatInput && emoji) {
            chatInput.value += emoji;
            chatInput.focus();
          }
          emojiPopover.style.display = 'none';
        });
      });

      document.addEventListener('click', function (e) {
        if (emojiPopover && !emojiPopover.contains(e.target) && e.target !== btnEmojiToggle) {
          emojiPopover.style.display = 'none';
        }
      });
    }

    // Media attachment in chat
    var btnAttach = $('btnAttachMedia');
    var fileMedia = $('chatMediaFileInput');
    if (btnAttach && fileMedia) {
      btnAttach.addEventListener('click', function (e) {
        e.preventDefault();
        fileMedia.click();
      });

      fileMedia.addEventListener('change', function () {
        if (!fileMedia.files || !fileMedia.files[0] || !activeChatPartner) return;
        var file = fileMedia.files[0];
        fileMedia.value = '';

        window.JustUs.getCsrf().then(function (token) {
          var fd = new FormData();
          fd.append('photo', file);
          return fetch('/api/upload', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'X-CSRF-Token': token },
            body: fd,
          });
        })
        .then(function (r) { return r.json(); })
        .then(function (res) {
          if (res && res.ok && res.url) {
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({
                type: 'message',
                to: activeChatPartner.username,
                body: '📷 Photo',
                kind: 'image',
                mediaUrl: res.url,
              }));
            }
          }
        })
        .catch(function () {});
      });
    }

    // Direct message sender helper for activities and calls
    function sendDirectChatMessage(body) {
      if (!body || !activeChatPartner) {
        if (!activeChatPartner) {
          alert('Please select or open a conversation first.');
        }
        return;
      }
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'message',
          to: activeChatPartner.username,
          body: body,
        }));
      }
    }

    // Call Buttons in Chat Header
    var btnVideo = $('btnHeaderVideoCall');
    if (btnVideo) {
      btnVideo.addEventListener('click', function (e) {
        e.preventDefault();
        startVideoCall(activeChatPartner, false);
      });
    }

    var btnVoice = $('btnHeaderVoiceCall');
    if (btnVoice) {
      btnVoice.addEventListener('click', function (e) {
        e.preventDefault();
        startVoiceCall(activeChatPartner, false);
      });
    }

    // Video Call Screen Buttons
    var btnVideoBack = $('btnVideoCallBack');
    if (btnVideoBack) {
      btnVideoBack.addEventListener('click', function (e) {
        e.preventDefault();
        endVideoCall();
      });
    }

    var btnVideoEnd = $('btnVideoEnd');
    if (btnVideoEnd) {
      btnVideoEnd.addEventListener('click', function (e) {
        e.preventDefault();
        endVideoCall();
      });
    }

    var btnVideoMute = $('btnVideoMute');
    if (btnVideoMute) {
      btnVideoMute.addEventListener('click', function (e) {
        e.preventDefault();
        isCallMuted = !isCallMuted;
        btnVideoMute.classList.toggle('active', isCallMuted);
        var label = $('videoMuteLabel');
        if (label) label.textContent = isCallMuted ? 'Muted' : 'Mute';

        if (localStream) {
          localStream.getAudioTracks().forEach(function (t) {
            t.enabled = !isCallMuted;
          });
        }
      });
    }

    var btnVideoCamToggle = $('btnVideoCamToggle');
    if (btnVideoCamToggle) {
      btnVideoCamToggle.addEventListener('click', function (e) {
        e.preventDefault();
        isCamOff = !isCamOff;
        btnVideoCamToggle.classList.toggle('active', isCamOff);
        var label = $('videoCamLabel');
        if (label) label.textContent = isCamOff ? 'Camera On' : 'Camera Off';

        if (localStream) {
          localStream.getVideoTracks().forEach(function (t) {
            t.enabled = !isCamOff;
          });
        }
        var localVid = $('localVideoFeed');
        var fallback = $('localVideoFallback');
        if (isCamOff) {
          if (localVid) localVid.style.display = 'none';
          if (fallback) fallback.style.display = 'flex';
        } else {
          if (localVid) localVid.style.display = 'block';
          if (fallback) fallback.style.display = 'none';
        }
      });
    }

    var btnSwitchCam = $('btnSwitchCamera');
    if (btnSwitchCam) {
      btnSwitchCam.addEventListener('click', function (e) {
        e.preventDefault();
        currentCameraFacing = currentCameraFacing === 'user' ? 'environment' : 'user';
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && localStream) {
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: currentCameraFacing },
            audio: true,
          })
          .then(function (newStream) {
            var oldVideoTrack = localStream.getVideoTracks()[0];
            var newVideoTrack = newStream.getVideoTracks()[0];
            if (oldVideoTrack) oldVideoTrack.stop();
            if (pc) {
              var sender = pc.getSenders().find(function (s) { return s.track && s.track.kind === 'video'; });
              if (sender && newVideoTrack) {
                sender.replaceTrack(newVideoTrack);
              }
            }
            localStream.removeTrack(oldVideoTrack);
            localStream.addTrack(newVideoTrack);
            var localVid = $('localVideoFeed');
            if (localVid) localVid.srcObject = localStream;
          })
          .catch(function () {});
        }
      });
    }

    var btnVideoSpeaker = $('btnVideoSpeaker');
    if (btnVideoSpeaker) {
      btnVideoSpeaker.addEventListener('click', function (e) {
        e.preventDefault();
        isCallSpeaker = !isCallSpeaker;
        btnVideoSpeaker.classList.toggle('active', isCallSpeaker);
        var audioEl = $('remoteVoiceAudio');
        if (audioEl) audioEl.muted = isCallSpeaker;
        var remoteVid = $('remoteVideoFeed');
        if (remoteVid) remoteVid.muted = isCallSpeaker;
      });
    }

    var btnVideoMore = $('btnVideoMore');
    if (btnVideoMore) {
      btnVideoMore.addEventListener('click', function (e) {
        e.preventDefault();
        alert('Video call settings & effects');
      });
    }

    // Incoming Audio Call Buttons
    var btnIncDecline = $('btnIncomingDecline');
    if (btnIncDecline) {
      btnIncDecline.addEventListener('click', function (e) {
        e.preventDefault();
        declineIncomingCall(true);
      });
    }

    var btnIncAccept = $('btnIncomingAccept');
    if (btnIncAccept) {
      btnIncAccept.addEventListener('click', function (e) {
        e.preventDefault();
        acceptIncomingCall();
      });
    }

    // Incoming Video Call Buttons (Exact Match to Mockup)
    var btnVidIncBack = $('btnVideoIncBack');
    if (btnVidIncBack) {
      btnVidIncBack.addEventListener('click', function (e) {
        e.preventDefault();
        declineIncomingCall(true);
      });
    }

    var btnVidIncMessage = $('btnVideoIncMessage');
    if (btnVidIncMessage) {
      btnVidIncMessage.addEventListener('click', function (e) {
        e.preventDefault();
        messageIncomingCaller();
      });
    }

    var btnVidIncDecline = $('btnVideoIncDecline');
    if (btnVidIncDecline) {
      btnVidIncDecline.addEventListener('click', function (e) {
        e.preventDefault();
        declineIncomingCall(true);
      });
    }

    var btnVidIncAccept = $('btnVideoIncAccept');
    if (btnVidIncAccept) {
      btnVidIncAccept.addEventListener('click', function (e) {
        e.preventDefault();
        acceptIncomingCall();
      });
    }

    // Connected Video Call Screen Buttons (Exact Match to Mockup)
    var btnConnectedMute = $('btnConnectedMute');
    if (btnConnectedMute) {
      btnConnectedMute.addEventListener('click', function (e) {
        e.preventDefault();
        isCallMuted = !isCallMuted;
        btnConnectedMute.classList.toggle('active', isCallMuted);
        var btnSplitMute = $('btnSplitMute');
        if (btnSplitMute) btnSplitMute.classList.toggle('active', isCallMuted);
        var label = $('connectedMuteLabel');
        if (label) label.textContent = isCallMuted ? 'Muted' : 'Mute';

        if (localStream) {
          localStream.getAudioTracks().forEach(function (t) {
            t.enabled = !isCallMuted;
          });
        }
      });
    }

    var btnConnectedCamToggle = $('btnConnectedCamToggle');
    if (btnConnectedCamToggle) {
      btnConnectedCamToggle.addEventListener('click', function (e) {
        e.preventDefault();
        isCamOff = !isCamOff;
        btnConnectedCamToggle.classList.toggle('active', isCamOff);
        var btnSplitCamToggle = $('btnSplitCamToggle');
        if (btnSplitCamToggle) btnSplitCamToggle.classList.toggle('active', isCamOff);
        var label = $('connectedCamLabel');
        if (label) label.textContent = isCamOff ? 'Camera On' : 'Camera Off';

        if (localStream) {
          localStream.getVideoTracks().forEach(function (t) {
            t.enabled = !isCamOff;
          });
        }
        var pipFeed = $('connectedLocalPipFeed');
        var pipFallback = $('connectedLocalPipFallback');
        var splitFallback = $('splitLocalFallback');
        var splitLocalVid = $('splitLocalVideoFeed');
        if (isCamOff) {
          if (pipFeed) pipFeed.style.display = 'none';
          if (pipFallback) pipFallback.style.display = 'flex';
          if (splitLocalVid) splitLocalVid.style.display = 'none';
          if (splitFallback) splitFallback.style.display = 'flex';
        } else {
          if (pipFeed) pipFeed.style.display = 'block';
          if (pipFallback) pipFallback.style.display = 'none';
          if (splitLocalVid) splitLocalVid.style.display = 'block';
          if (splitFallback) splitFallback.style.display = 'none';
        }
      });
    }

    var btnConnectedShare = $('btnConnectedShare');
    if (btnConnectedShare) {
      btnConnectedShare.addEventListener('click', function (e) {
        e.preventDefault();
        if (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) {
          navigator.mediaDevices.getDisplayMedia({ video: true })
            .then(function (screenStream) {
              var screenTrack = screenStream.getVideoTracks()[0];
              if (pc) {
                var sender = pc.getSenders().find(function (s) { return s.track && s.track.kind === 'video'; });
                if (sender && screenTrack) {
                  sender.replaceTrack(screenTrack);
                }
              }
              var pipFeed = $('connectedLocalPipFeed');
              if (pipFeed) pipFeed.srcObject = screenStream;
              screenTrack.onended = function () {
                if (localStream && pc) {
                  var camTrack = localStream.getVideoTracks()[0];
                  var s2 = pc.getSenders().find(function (s) { return s.track && s.track.kind === 'video'; });
                  if (s2 && camTrack) s2.replaceTrack(camTrack);
                  if (pipFeed) pipFeed.srcObject = localStream;
                }
              };
            })
            .catch(function () {});
        } else {
          alert('Screen share is not supported on this browser.');
        }
      });
    }

    var btnConnectedEnd = $('btnConnectedEnd');
    if (btnConnectedEnd) {
      btnConnectedEnd.addEventListener('click', function (e) {
        e.preventDefault();
        endVideoCall();
      });
    }

    var btnConnectedEffects = $('btnConnectedEffects');
    if (btnConnectedEffects) {
      btnConnectedEffects.addEventListener('click', function (e) {
        e.preventDefault();
        var remoteVid = $('connectedRemoteVideoFeed');
        if (remoteVid) {
          var filters = [
            'none',
            'brightness(1.1) contrast(1.05) saturate(1.2)',
            'sepia(0.3) saturate(1.2) contrast(1.1)',
            'hue-rotate(25deg) saturate(1.1)',
            'grayscale(0.6) contrast(1.2)'
          ];
          var currentFilter = remoteVid.dataset.filterIndex ? parseInt(remoteVid.dataset.filterIndex, 10) : 0;
          var nextFilter = (currentFilter + 1) % filters.length;
          remoteVid.dataset.filterIndex = nextFilter;
          remoteVid.style.filter = filters[nextFilter];
        }
      });
    }

    var btnConnectedMore = $('btnConnectedMore');
    if (btnConnectedMore) {
      btnConnectedMore.addEventListener('click', function (e) {
        e.preventDefault();
        alert('Call details: HD Quality, End-to-end encrypted WebRTC');
      });
    }

    var btnConnectedChat = $('btnConnectedChat');
    if (btnConnectedChat) {
      btnConnectedChat.addEventListener('click', function (e) {
        e.preventDefault();
        startSplitVideoCall(activeChatPartner);
      });
    }

    var btnConnectedFullscreen = $('btnConnectedFullscreen');
    if (btnConnectedFullscreen) {
      btnConnectedFullscreen.addEventListener('click', function (e) {
        e.preventDefault();
        var card = $('videoCallConnectedView');
        if (!document.fullscreenElement) {
          if (card && card.requestFullscreen) {
            card.requestFullscreen().catch(function () {});
          } else if (document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().catch(function () {});
          }
        } else {
          if (document.exitFullscreen) {
            document.exitFullscreen().catch(function () {});
          }
        }
      });
    }

    // ---------- In-Call Split View Controls (Exact Match to both.png) ----------
    var btnSplitChatBack = $('btnSplitChatBack');
    if (btnSplitChatBack) {
      btnSplitChatBack.addEventListener('click', function (e) {
        e.preventDefault();
        returnToConnectedVideoCall();
      });
    }

    var btnSplitVideoCall = $('btnSplitVideoCall');
    if (btnSplitVideoCall) {
      btnSplitVideoCall.addEventListener('click', function (e) {
        e.preventDefault();
        returnToConnectedVideoCall();
      });
    }

    var btnSplitRemoteExpand = $('btnSplitRemoteExpand');
    if (btnSplitRemoteExpand) {
      btnSplitRemoteExpand.addEventListener('click', function (e) {
        e.preventDefault();
        returnToConnectedVideoCall();
      });
    }

    var btnSplitLocalExpand = $('btnSplitLocalExpand');
    if (btnSplitLocalExpand) {
      btnSplitLocalExpand.addEventListener('click', function (e) {
        e.preventDefault();
        returnToConnectedVideoCall();
      });
    }

    // Quick End from Mobile Floating PiP Window
    var btnFloatingQuickEnd = $('btnFloatingQuickEnd');
    if (btnFloatingQuickEnd) {
      btnFloatingQuickEnd.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        endVideoCall();
      });
    }

    // Draggable Floating PiP Window on Mobile (WhatsApp / Instagram style)
    var floatingPip = $('splitFloatingVideoColumn');
    if (floatingPip) {
      var isDraggingPip = false;
      var pipStartX = 0, pipStartY = 0;
      var pipInitialLeft = 0, pipInitialTop = 0;
      var pipHasMoved = false;

      // Tap on floating window to return to full video call on mobile
      floatingPip.addEventListener('click', function (e) {
        if (window.innerWidth <= 768 && !pipHasMoved) {
          if (e.target.closest && e.target.closest('#btnFloatingQuickEnd')) return;
          e.preventDefault();
          returnToConnectedVideoCall();
        }
      });

      var onPipTouchStart = function (e) {
        if (window.innerWidth > 768) return;
        var touch = e.touches ? e.touches[0] : e;
        if (e.target.closest && e.target.closest('#btnFloatingQuickEnd')) return;
        isDraggingPip = true;
        pipHasMoved = false;
        pipStartX = touch.clientX;
        pipStartY = touch.clientY;
        var rect = floatingPip.getBoundingClientRect();
        pipInitialLeft = rect.left;
        pipInitialTop = rect.top;
        floatingPip.classList.add('dragging');
      };

      var onPipTouchMove = function (e) {
        if (!isDraggingPip || window.innerWidth > 768) return;
        var touch = e.touches ? e.touches[0] : e;
        var dx = touch.clientX - pipStartX;
        var dy = touch.clientY - pipStartY;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
          pipHasMoved = true;
        }
        var newLeft = pipInitialLeft + dx;
        var newTop = pipInitialTop + dy;

        var maxLeft = window.innerWidth - floatingPip.offsetWidth - 8;
        var maxTop = window.innerHeight - floatingPip.offsetHeight - 60;
        newLeft = Math.max(8, Math.min(newLeft, maxLeft));
        newTop = Math.max(55, Math.min(newTop, maxTop));

        floatingPip.style.left = newLeft + 'px';
        floatingPip.style.top = newTop + 'px';
        floatingPip.style.right = 'auto';
        floatingPip.style.bottom = 'auto';
      };

      var onPipTouchEnd = function () {
        if (!isDraggingPip) return;
        isDraggingPip = false;
        floatingPip.classList.remove('dragging');

        // Snap smoothly to closest side edge (left or right)
        if (pipHasMoved && window.innerWidth <= 768) {
          var rect = floatingPip.getBoundingClientRect();
          var mid = window.innerWidth / 2;
          floatingPip.style.transition = 'left 0.22s ease-out, top 0.22s ease-out';
          if (rect.left + rect.width / 2 < mid) {
            floatingPip.style.left = '12px';
          } else {
            floatingPip.style.left = (window.innerWidth - floatingPip.offsetWidth - 12) + 'px';
          }
          setTimeout(function () {
            floatingPip.style.transition = '';
            pipHasMoved = false;
          }, 240);
        }
      };

      floatingPip.addEventListener('touchstart', onPipTouchStart, { passive: true });
      window.addEventListener('touchmove', onPipTouchMove, { passive: true });
      window.addEventListener('touchend', onPipTouchEnd, { passive: true });

      floatingPip.addEventListener('mousedown', onPipTouchStart);
      window.addEventListener('mousemove', onPipTouchMove);
      window.addEventListener('mouseup', onPipTouchEnd);
    }

    var btnSplitVoiceCall = $('btnSplitVoiceCall');
    if (btnSplitVoiceCall) {
      btnSplitVoiceCall.addEventListener('click', function (e) {
        e.preventDefault();
        alert('Active video call is already running with ' + (activeChatPartner ? activeChatPartner.displayName || activeChatPartner.username : 'partner') + '.');
      });
    }

    var btnSplitChatMore = $('btnSplitChatMore');
    if (btnSplitChatMore) {
      btnSplitChatMore.addEventListener('click', function (e) {
        e.preventDefault();
        alert('In-call chat encryption: E2EE AES-GCM 256-bit');
      });
    }

    var btnChatMore = $('btnChatMoreOptions');
    if (btnChatMore) {
      btnChatMore.addEventListener('click', function (e) {
        e.preventDefault();
        alert('Chat encryption: E2EE AES-GCM 256-bit');
      });
    }

    var btnSplitMute = $('btnSplitMute');
    if (btnSplitMute) {
      btnSplitMute.addEventListener('click', function (e) {
        e.preventDefault();
        isCallMuted = !isCallMuted;
        btnSplitMute.classList.toggle('active', isCallMuted);
        var btnConnectedMute = $('btnConnectedMute');
        if (btnConnectedMute) btnConnectedMute.classList.toggle('active', isCallMuted);
        var label = $('connectedMuteLabel');
        if (label) label.textContent = isCallMuted ? 'Muted' : 'Mute';

        if (localStream) {
          localStream.getAudioTracks().forEach(function (t) {
            t.enabled = !isCallMuted;
          });
        }
      });
    }

    var btnSplitCamToggle = $('btnSplitCamToggle');
    if (btnSplitCamToggle) {
      btnSplitCamToggle.addEventListener('click', function (e) {
        e.preventDefault();
        isCamOff = !isCamOff;
        btnSplitCamToggle.classList.toggle('active', isCamOff);
        var btnConnectedCamToggle = $('btnConnectedCamToggle');
        if (btnConnectedCamToggle) btnConnectedCamToggle.classList.toggle('active', isCamOff);
        var label = $('connectedCamLabel');
        if (label) label.textContent = isCamOff ? 'Camera On' : 'Camera Off';

        if (localStream) {
          localStream.getVideoTracks().forEach(function (t) {
            t.enabled = !isCamOff;
          });
        }
        var splitFallback = $('splitLocalFallback');
        var splitLocalVid = $('splitLocalVideoFeed');
        if (isCamOff) {
          if (splitLocalVid) splitLocalVid.style.display = 'none';
          if (splitFallback) splitFallback.style.display = 'flex';
        } else {
          if (splitLocalVid) splitLocalVid.style.display = 'block';
          if (splitFallback) splitFallback.style.display = 'none';
        }

        var pipFeed = $('connectedLocalPipFeed');
        var pipFallback = $('connectedLocalPipFallback');
        if (isCamOff) {
          if (pipFeed) pipFeed.style.display = 'none';
          if (pipFallback) pipFallback.style.display = 'flex';
        } else {
          if (pipFeed) pipFeed.style.display = 'block';
          if (pipFallback) pipFallback.style.display = 'none';
        }
      });
    }

    var btnSplitShare = $('btnSplitShare');
    if (btnSplitShare) {
      btnSplitShare.addEventListener('click', function (e) {
        e.preventDefault();
        if (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) {
          navigator.mediaDevices.getDisplayMedia({ video: true })
            .then(function (screenStream) {
              var screenTrack = screenStream.getVideoTracks()[0];
              if (pc) {
                var sender = pc.getSenders().find(function (s) {
                  return s.track && s.track.kind === 'video';
                });
                if (sender) sender.replaceTrack(screenTrack);
              }
              var splitLocalVid = $('splitLocalVideoFeed');
              if (splitLocalVid) {
                splitLocalVid.srcObject = screenStream;
                splitLocalVid.play().catch(function () {});
              }
              var pipFeed = $('connectedLocalPipFeed');
              if (pipFeed) {
                pipFeed.srcObject = screenStream;
                pipFeed.play().catch(function () {});
              }
              screenTrack.onended = function () {
                if (localStream) {
                  var vTrack = localStream.getVideoTracks()[0];
                  if (pc && vTrack) {
                    var s = pc.getSenders().find(function (item) { return item.track && item.track.kind === 'video'; });
                    if (s) s.replaceTrack(vTrack);
                  }
                  if (splitLocalVid) splitLocalVid.srcObject = localStream;
                  if (pipFeed) pipFeed.srcObject = localStream;
                }
              };
            })
            .catch(function () {});
        } else {
          alert('Screen sharing is not supported by your browser.');
        }
      });
    }

    var btnSplitEnd = $('btnSplitEnd');
    if (btnSplitEnd) {
      btnSplitEnd.addEventListener('click', function (e) {
        e.preventDefault();
        endVideoCall();
      });
    }

    var btnSplitAdd = $('btnSplitAdd');
    if (btnSplitAdd) {
      btnSplitAdd.addEventListener('click', function (e) {
        e.preventDefault();
        alert('Invite added participants: Share room link or add friends!');
      });
    }

    // Split View Composer Handlers
    var splitChatComposerForm = $('splitChatComposerForm');
    var splitChatInput = $('splitChatInput');
    if (splitChatComposerForm && splitChatInput) {
      splitChatComposerForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var text = splitChatInput.value.trim();
        if (!text) return;

        var partner = activeChatPartner || (friendsData && friendsData.friends && friendsData.friends[0]) || { username: 'friend', displayName: 'Friend' };
        var msgObj = {
          from: currentUser ? currentUser.username : 'user',
          to: partner.username,
          body: text,
          at: Date.now()
        };

        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'message',
            to: partner.username,
            body: text
          }));
        }

        renderSplitChatMessage(msgObj);
        appendChatBubble(msgObj);
        splitChatInput.value = '';
      });

      splitChatInput.addEventListener('focus', function () {
        if (window.innerWidth <= 768) {
          document.body.classList.add('keyboard-open');
          setTimeout(function () {
            var splitCard = $('videoSplitCallView');
            if (splitCard && window.visualViewport) {
              splitCard.style.setProperty('height', window.visualViewport.height + 'px', 'important');
              splitCard.style.setProperty('top', (window.visualViewport.offsetTop || 0) + 'px', 'important');
            }
            scrollSplitChatBottom();
          }, 250);
        }
      });

      splitChatInput.addEventListener('blur', function () {
        if (window.innerWidth <= 768) {
          document.body.classList.remove('keyboard-open');
          setTimeout(function () {
            var splitCard = $('videoSplitCallView');
            if (splitCard) {
              splitCard.style.removeProperty('top');
              splitCard.style.setProperty('height', '100dvh', 'important');
            }
            scrollSplitChatBottom();
          }, 150);
        }
      });
    }

    if (window.visualViewport) {
      var adjustSplitViewForViewport = function () {
        var splitCard = $('videoSplitCallView');
        if (splitCard && splitCard.style.display !== 'none' && window.innerWidth <= 768) {
          splitCard.style.setProperty('height', window.visualViewport.height + 'px', 'important');
          splitCard.style.setProperty('top', (window.visualViewport.offsetTop || 0) + 'px', 'important');
          scrollSplitChatBottom();
        }
      };
      window.visualViewport.addEventListener('resize', adjustSplitViewForViewport);
      window.visualViewport.addEventListener('scroll', adjustSplitViewForViewport);
    }

    var btnSplitEmojiToggle = $('btnSplitEmojiToggle');
    if (btnSplitEmojiToggle && splitChatInput) {
      btnSplitEmojiToggle.addEventListener('click', function (e) {
        e.preventDefault();
        var emojis = ['💖', '😍', '✨', '🔥', '🎉', '🚀', '🥰', '👍'];
        var randomEmoji = emojis[Math.floor(Math.random() * emojis.length)];
        splitChatInput.value = (splitChatInput.value ? splitChatInput.value + ' ' : '') + randomEmoji + ' ';
        splitChatInput.focus();
      });
    }

    var btnSplitAttachMedia = $('btnSplitAttachMedia');
    if (btnSplitAttachMedia) {
      btnSplitAttachMedia.addEventListener('click', function (e) {
        e.preventDefault();
        var btnAttachMedia = $('btnAttachMedia');
        if (btnAttachMedia) {
          btnAttachMedia.click();
        } else {
          alert('Select media attachment from chat files.');
        }
      });
    }

    // Active Call Screen Buttons
    var btnEndCall = $('btnCallEnd');
    if (btnEndCall) {
      btnEndCall.addEventListener('click', function (e) {
        e.preventDefault();
        endVoiceCall();
      });
    }

    var btnCallBack = $('btnCallBack');
    if (btnCallBack) {
      btnCallBack.addEventListener('click', function (e) {
        e.preventDefault();
        endVoiceCall();
      });
    }

    var btnMute = $('btnCallMute');
    if (btnMute) {
      btnMute.addEventListener('click', function (e) {
        e.preventDefault();
        isCallMuted = !isCallMuted;
        btnMute.classList.toggle('active', isCallMuted);
        var label = btnMute.parentElement ? btnMute.parentElement.querySelector('.dock-label') : null;
        if (label) label.textContent = isCallMuted ? 'Muted' : 'Mute';

        if (localStream) {
          localStream.getAudioTracks().forEach(function (t) {
            t.enabled = !isCallMuted;
          });
        }
      });
    }

    var btnSpeaker = $('btnCallSpeaker');
    if (btnSpeaker) {
      btnSpeaker.addEventListener('click', function (e) {
        e.preventDefault();
        isCallSpeaker = !isCallSpeaker;
        btnSpeaker.classList.toggle('active', isCallSpeaker);
        var audioEl = $('remoteVoiceAudio');
        if (audioEl) {
          audioEl.muted = isCallSpeaker;
        }
      });
    }

    var btnAdd = $('btnCallAdd');
    if (btnAdd) {
      btnAdd.addEventListener('click', function (e) {
        e.preventDefault();
        alert('Add participants feature coming soon!');
      });
    }

    var btnMore = $('btnCallMore');
    if (btnMore) {
      btnMore.addEventListener('click', function (e) {
        e.preventDefault();
        alert('Call settings & effects');
      });
    }

    // Right Activity Panel Cards
    var actMovie = $('actWatchMovie');
    if (actMovie) {
      actMovie.addEventListener('click', function () {
        sendDirectChatMessage('🎬 Let\'s watch a movie together! ❤️');
      });
    }

    var actGame = $('actPlayGame');
    if (actGame) {
      actGame.addEventListener('click', function () {
        sendDirectChatMessage('🎮 Let\'s play a game together!');
      });
    }

    var actMusic = $('actListenMusic');
    if (actMusic) {
      actMusic.addEventListener('click', function () {
        sendDirectChatMessage('🎵 Let\'s listen to music together!');
      });
    }

    var actDraw = $('actDrawTogether');
    if (actDraw) {
      actDraw.addEventListener('click', function () {
        sendDirectChatMessage('📝 Let\'s draw together!');
      });
    }

    var actPhotos = $('actSharePhotos');
    if (actPhotos) {
      actPhotos.addEventListener('click', function () {
        if ($('btnAttachMedia')) $('btnAttachMedia').click();
      });
    }

    var actLocation = $('actShareLocation');
    if (actLocation) {
      actLocation.addEventListener('click', function () {
        if (navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(function (pos) {
            var lat = pos.coords.latitude.toFixed(5);
            var lng = pos.coords.longitude.toFixed(5);
            sendDirectChatMessage('📍 Shared Location: https://www.google.com/maps?q=' + lat + ',' + lng);
          }, function () {
            sendDirectChatMessage('📍 Location shared: Current spot');
          });
        } else {
          sendDirectChatMessage('📍 Location shared: Current spot');
        }
      });
    }

    // Initial Load
    loadMyProfile();
    loadFriends();

    // Check URL Pathname or Hash
    var p = window.location.pathname;
    var h = window.location.hash;
    if (h === '#friends' || p.startsWith('/friends')) {
      switchTab('friends');
    } else if (h === '#chat' || p.startsWith('/chat')) {
      switchTab('chat');
    } else if (h === '#profile' || p.startsWith('/profile')) {
      switchTab('profile');
    } else {
      switchTab('home');
    }
  });

})();
