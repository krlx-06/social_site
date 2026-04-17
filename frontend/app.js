

'use strict';



let currentUser        = null;
let allUsers           = [];
let activeChatUserId   = null;
let activeGroupId      = null;
let activeConvTab      = 'dm';
let dmPollInterval     = null;
let unreadPollInterval = null;
let groupList          = [];

window.addEventListener('DOMContentLoaded', async () => {
    const res  = await fetch('/api/me');
    const data = await res.json();

    if (data.loggedIn) {
        currentUser = data.user;
        setLoggedIn();
        navigate('wall');
        startUnreadPoll();
    } else {
        setLoggedOut();
        navigate('login');
    }

    // Enter klávesy pro přihlášení
    document.getElementById('login-password')?.addEventListener('keydown', e => {
        if (e.key === 'Enter') doLogin();
    });
});


function navigate(page, userId = null) {
    if (!currentUser && !['login', 'register'].includes(page)) page = 'login';

    document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
    document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));

    const pageEl = document.getElementById(`page-${page}`);
    if (pageEl) pageEl.classList.remove('hidden');

    const navEl = document.getElementById(`nav-${page}`);
    if (navEl) navEl.classList.add('active');

    document.getElementById('nav-links').classList.remove('open');

    if (page !== 'messages' && dmPollInterval) {
        clearInterval(dmPollInterval);
        dmPollInterval = null;
    }

    switch (page) {
        case 'wall':        loadWall(); break;
        case 'users':       loadUsers(); break;
        case 'messages':    loadMessages(); break;
        case 'profile':     loadProfile(); break;
        case 'user-detail': loadUserDetail(userId); break;
    }
}

function toggleMenu() {
    document.getElementById('nav-links').classList.toggle('open');
}

// ══════════════════════════════════════════════════════════════════════════
// 3. AUTH STATE UI
// ══════════════════════════════════════════════════════════════════════════

function setLoggedIn() {
    document.querySelectorAll('.auth-link').forEach(el => el.classList.remove('hidden'));
    document.getElementById('nav-login').classList.add('hidden');
    document.getElementById('nav-register').classList.add('hidden');
    renderUserChip();
    renderNewPostAuthor();
}

function setLoggedOut() {
    document.querySelectorAll('.auth-link').forEach(el => el.classList.add('hidden'));
    document.getElementById('nav-login').classList.remove('hidden');
    document.getElementById('nav-register').classList.remove('hidden');
}

function renderUserChip() {
    const chip = document.getElementById('user-chip');
    chip.innerHTML = `${avatarHtml(currentUser, 26)} ${currentUser.first_name}`;
}

function renderNewPostAuthor() {
    const el = document.getElementById('new-post-author-chip');
    if (!el) return;
    el.innerHTML = `${avatarHtml(currentUser, 32)} <span style="font-weight:600;font-size:.88rem;color:var(--text-muted)">Co chceš sdílet, ${esc(currentUser.first_name)}?</span>`;
}


async function doLogin() {
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    const errEl    = document.getElementById('login-error');
    errEl.textContent = '';

    if (!username || !password) { errEl.textContent = 'Vyplň všechna pole.'; return; }

    const data = await apiFetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
    });

    if (data?.success) {
        currentUser = data.user;
        setLoggedIn();
        navigate('wall');
        startUnreadPoll();
    } else {
        errEl.textContent = data?.message || 'Špatné přihlašovací údaje.';
    }
}

async function doRegister() {
    const firstName  = document.getElementById('reg-firstname').value.trim();
    const lastName   = document.getElementById('reg-lastname').value.trim();
    const age        = parseInt(document.getElementById('reg-age').value);
    const gender     = document.getElementById('reg-gender').value;
    const username   = document.getElementById('reg-username').value.trim();
    const password   = document.getElementById('reg-password').value;
    const croppedB64 = document.getElementById('reg-avatar-cropped').value;
    const errEl      = document.getElementById('reg-error');
    errEl.textContent = '';

    if (!firstName || !lastName || !age || !username || !password) {
        errEl.textContent = 'Vyplň všechna povinná pole.'; return;
    }
    if (age < 13) { errEl.textContent = 'Musíš mít alespoň 13 let.'; return; }
    if (password.length < 6) { errEl.textContent = 'Heslo musí mít alespoň 6 znaků.'; return; }

    const form = new FormData();
    form.append('firstName', firstName);
    form.append('lastName',  lastName);
    form.append('age',       age);
    form.append('gender',    gender);
    form.append('username',  username);
    form.append('password',  password);

    if (croppedB64) {
        form.append('avatar', base64ToBlob(croppedB64), 'avatar.jpg');
    }

    const data = await apiFetch('/api/register', { method: 'POST', body: form });
    if (data?.success) {
        showToast('Účet vytvořen! Přihlas se.', 'success');
        navigate('login');
        document.getElementById('login-username').value = username;
    } else {
        errEl.textContent = data?.message || 'Chyba při registraci.';
    }
}

async function logout() {
    await fetch('/api/logout', { method: 'POST' });
    currentUser = null;
    clearInterval(unreadPollInterval);
    clearInterval(dmPollInterval);
    setLoggedOut();
    navigate('login');
}



let cropperInstance  = null;
let cropTargetId     = null;
let cropPreviewId    = null;
let cropAspectRatio  = 1;
let cropCallback     = null;

function openCropper(inputEl, targetId, previewId, aspectRatio = 1, cb = null) {
    const file = inputEl.files[0];
    if (!file) return;

    cropTargetId    = targetId;
    cropPreviewId   = previewId;
    cropAspectRatio = aspectRatio;
    cropCallback    = cb;

    const reader = new FileReader();
    reader.onload = e => {
        const cropImg = document.getElementById('crop-image');
        cropImg.src = e.target.result;
        document.getElementById('crop-modal').classList.remove('hidden');

        if (cropperInstance) { cropperInstance.destroy(); cropperInstance = null; }

        cropperInstance = new Cropper(cropImg, {
            aspectRatio,
            viewMode: 1,
            autoCropArea: 0.9,
            movable: true,
            zoomable: true,
            rotatable: false
        });
    };
    reader.readAsDataURL(file);
}

function confirmCrop() {
    if (!cropperInstance) return;

    const canvas = cropperInstance.getCroppedCanvas({ maxWidth: 1200, maxHeight: 1200 });
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);

    document.getElementById(cropTargetId).value = dataUrl;

    if (cropPreviewId) {
        const previewEl = document.getElementById(cropPreviewId);
        if (previewEl) {
            if (previewEl.tagName === 'IMG') {
                previewEl.src = dataUrl;
                // Show parent wrap
                const wrap = previewEl.closest('.image-preview-wrap');
                if (wrap) wrap.classList.remove('hidden');
            } else {
                previewEl.innerHTML = `<img src="${dataUrl}" alt="" style="width:80px;height:80px;border-radius:50%;object-fit:cover;">`;
            }
        }
    }

    if (cropCallback) cropCallback(dataUrl);

    document.getElementById('crop-modal').classList.add('hidden');
    cropperInstance.destroy();
    cropperInstance = null;
}

function cancelCrop() {
    document.getElementById('crop-modal').classList.add('hidden');
    if (cropperInstance) { cropperInstance.destroy(); cropperInstance = null; }
}

function removePostImage() {
    document.getElementById('post-image-cropped').value = '';
    document.getElementById('post-image-preview-wrap').classList.add('hidden');
    document.getElementById('post-image-raw').value = '';
}

function removeEditPostImage() {
    document.getElementById('edit-post-image-cropped').value  = '';
    document.getElementById('edit-post-remove-image').value   = '1';
    document.getElementById('edit-post-img-preview-wrap').classList.add('hidden');
}


let storiesData          = [];
let currentStoryAuthorIdx = 0;
let currentStoryIdx      = 0;
let storyTimer           = null;

async function loadStoriesBar() {
    const bar = document.getElementById('stories-bar');
    if (!bar) return;

    storiesData = await apiFetch('/api/stories') || [];

    bar.innerHTML = '';

    // "Přidat story" tlačítko
    const addRing = document.createElement('div');
    addRing.className = 'story-ring';
    addRing.onclick = () => openStoryUploadModal();
    addRing.innerHTML = `
        <div class="story-avatar-wrap own-story" style="cursor:pointer">
            ${currentUser?.avatar
                ? `<img src="${currentUser.avatar}" alt="" style="border:2px solid var(--bg)">`
                : `<div class="story-placeholder">${((currentUser?.first_name?.[0]||'')+(currentUser?.last_name?.[0]||'')).toUpperCase()||'?'}</div>`
            }
            <div class="story-add-btn">+</div>
        </div>
        <span class="story-label">Tvoje story</span>
    `;
    bar.appendChild(addRing);

    storiesData.forEach((authorGroup, idx) => {
        const allSeen = authorGroup.stories.every(s => s.viewed_by_me > 0);
        const ring = document.createElement('div');
        ring.className = 'story-ring';
        ring.onclick = () => openStoryViewer(idx);

        const avatarInner = authorGroup.avatar
            ? `<img src="${authorGroup.avatar}" alt="" style="border:2px solid var(--bg)">`
            : `<div class="story-placeholder">${((authorGroup.first_name?.[0]||'')+(authorGroup.last_name?.[0]||'')).toUpperCase()||'?'}</div>`;

        ring.innerHTML = `
            <div class="story-avatar-wrap ${allSeen ? 'seen' : ''}">
                ${avatarInner}
            </div>
            <span class="story-label">${esc(authorGroup.first_name)}</span>
        `;
        bar.appendChild(ring);
    });
}

function openStoryUploadModal() {
    document.getElementById('story-upload-modal').classList.remove('hidden');
    document.getElementById('story-caption').value = '';
    document.getElementById('story-upload-error').textContent = '';
    document.getElementById('story-img-cropped').value = '';
    document.getElementById('story-img-preview').innerHTML = `
        <span class="upload-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        </span>
        <span>Klikni pro nahrání</span><small>Zobrazí se 24 hodin</small>
    `;
}

function closeStoryUploadModal(e) {
    if (!e || e.target.id === 'story-upload-modal' || e.target.classList.contains('modal-close')) {
        document.getElementById('story-upload-modal').classList.add('hidden');
    }
}

function previewStoryImage(inputEl) {
    const file = inputEl.files[0];
    if (!file) return;
    openCropper(inputEl, 'story-img-cropped', 'story-img-preview', 9/16);
}

async function uploadStory() {
    const croppedB64 = document.getElementById('story-img-cropped').value;
    const caption    = document.getElementById('story-caption').value.trim();
    const errEl      = document.getElementById('story-upload-error');
    errEl.textContent = '';

    if (!croppedB64) { errEl.textContent = 'Vyber obrázek.'; return; }

    const form = new FormData();
    form.append('image', base64ToBlob(croppedB64), 'story.jpg');
    if (caption) form.append('caption', caption);

    const data = await apiFetch('/api/stories', { method: 'POST', body: form });
    if (data?.success) {
        closeStoryUploadModal();
        showToast('Story zveřejněna na 24 hodin!', 'success');
        loadStoriesBar();
    } else {
        errEl.textContent = 'Chyba při nahrávání.';
    }
}

function openStoryViewer(authorIdx) {
    if (!storiesData.length) return;
    currentStoryAuthorIdx = authorIdx;
    currentStoryIdx = 0;
    renderStoryViewer();
}

function renderStoryViewer() {
    // Remove existing viewer
    document.getElementById('story-viewer-overlay')?.remove();
    if (storyTimer) { clearTimeout(storyTimer); storyTimer = null; }

    const authorGroup = storiesData[currentStoryAuthorIdx];
    if (!authorGroup) return;
    const story = authorGroup.stories[currentStoryIdx];
    if (!story) return;

    // Mark viewed
    apiFetch(`/api/stories/${story.id}/view`, { method: 'POST' });

    const overlay = document.createElement('div');
    overlay.id = 'story-viewer-overlay';
    overlay.className = 'story-viewer';

    const totalStories = authorGroup.stories.length;
    const isOwn = story.author_id === currentUser?.id;

    const progressBars = authorGroup.stories.map((s, i) => `
        <div class="story-prog-bar ${i < currentStoryIdx ? 'done' : ''}">
            <div class="fill" id="story-bar-${i}"></div>
        </div>
    `).join('');

    overlay.innerHTML = `
        <div class="story-viewer-top">
            <div class="story-progress-bars">${progressBars}</div>
            <div class="story-viewer-meta">
                ${avatarHtml(authorGroup, 32, 'sv')}
                <span class="story-viewer-author">${esc(authorGroup.first_name)} ${esc(authorGroup.last_name)}</span>
                <span class="story-viewer-time">${formatDate(story.created_at)}</span>
            </div>
        </div>

        ${isOwn ? `<button class="story-delete-btn" onclick="deleteStory(${story.id})">Smazat</button>` : ''}
        <button class="story-viewer-close" onclick="closeStoryViewer()">✕</button>

        <img class="story-viewer-img" src="${story.image}" alt="">
        ${story.caption ? `<div class="story-viewer-caption">${esc(story.caption)}</div>` : ''}

        <div class="story-viewer-nav prev" onclick="prevStory()"></div>
        <div class="story-viewer-nav next" onclick="nextStory()"></div>
    `;

    document.body.appendChild(overlay);

    // Animate current progress bar — 5s per story
    const barEl = document.getElementById(`story-bar-${currentStoryIdx}`);
    if (barEl) {
        barEl.style.transition = 'width 5s linear';
        setTimeout(() => { barEl.style.width = '100%'; }, 50);
    }

    storyTimer = setTimeout(() => nextStory(), 5000);
}

function nextStory() {
    if (storyTimer) { clearTimeout(storyTimer); storyTimer = null; }
    const authorGroup = storiesData[currentStoryAuthorIdx];
    if (!authorGroup) return;

    if (currentStoryIdx < authorGroup.stories.length - 1) {
        currentStoryIdx++;
        renderStoryViewer();
    } else if (currentStoryAuthorIdx < storiesData.length - 1) {
        currentStoryAuthorIdx++;
        currentStoryIdx = 0;
        renderStoryViewer();
    } else {
        closeStoryViewer();
    }
}

function prevStory() {
    if (storyTimer) { clearTimeout(storyTimer); storyTimer = null; }
    if (currentStoryIdx > 0) {
        currentStoryIdx--;
        renderStoryViewer();
    } else if (currentStoryAuthorIdx > 0) {
        currentStoryAuthorIdx--;
        const prevGroup = storiesData[currentStoryAuthorIdx];
        currentStoryIdx = prevGroup.stories.length - 1;
        renderStoryViewer();
    }
}

function closeStoryViewer() {
    if (storyTimer) { clearTimeout(storyTimer); storyTimer = null; }
    document.getElementById('story-viewer-overlay')?.remove();
}

async function deleteStory(storyId) {
    const data = await apiFetch(`/api/stories/${storyId}`, { method: 'DELETE' });
    if (data?.success) {
        closeStoryViewer();
        showToast('Story smazána.', 'success');
        loadStoriesBar();
    }
}


async function loadWall() {
    const feed = document.getElementById('posts-feed');
    feed.innerHTML = spinner();

    // Load stories and posts in parallel
    await loadStoriesBar();

    const posts = await apiFetch('/api/posts');
    if (!posts?.length) {
        feed.innerHTML = emptyState('Zatím žádné příspěvky. Buď první!');
        return;
    }

    feed.innerHTML = '';
    posts.forEach((p, i) => {
        const card = renderPostCard(p);
        card.style.animationDelay = `${i * 35}ms`;
        feed.appendChild(card);
    });
}

async function submitPost() {
    const title    = document.getElementById('post-title').value.trim();
    const content  = document.getElementById('post-content').value.trim();
    const croppedB64 = document.getElementById('post-image-cropped').value;

    if (!title || !content) { showToast('Vyplň nadpis i text.', 'error'); return; }

    const form = new FormData();
    form.append('title',   title);
    form.append('content', content);
    if (croppedB64) form.append('image', base64ToBlob(croppedB64), 'post.jpg');

    const data = await apiFetch('/api/posts', { method: 'POST', body: form });
    if (data?.success) {
        document.getElementById('post-title').value   = '';
        document.getElementById('post-content').value = '';
        document.getElementById('post-image-cropped').value = '';
        document.getElementById('post-image-preview-wrap').classList.add('hidden');
        showToast('Příspěvek publikován!', 'success');
        loadWall();
    }
}



function renderPostCard(post, showAuthorLink = true) {
    const el = document.createElement('div');
    el.className = 'post-card card';
    el.id = `post-${post.id}`;

    const isOwn       = currentUser && post.author_id === currentUser.id;
    const authorClick = showAuthorLink ? `onclick="navigate('user-detail', ${post.author_id})"` : '';
    const editedTag   = post.edited ? `<span class="post-edited-tag">(upraveno)</span>` : '';

    el.innerHTML = `
        <div class="post-header">
            ${avatarHtml(post, 40)}
            <div class="post-meta">
                <div class="post-author" ${authorClick}>${esc(post.first_name)} ${esc(post.last_name)}</div>
                <div class="post-date">${formatDate(post.created_at)} ${editedTag}</div>
            </div>
            ${isOwn ? `
            <div class="post-options">
                <button class="post-options-btn" onclick="togglePostMenu(${post.id}, event)">•••</button>
                <div class="post-options-menu hidden" id="post-menu-${post.id}">
                    <button onclick="openEditPostModal(${post.id})">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                        Upravit
                    </button>
                    <button class="danger" onclick="deletePost(${post.id})">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
                        Smazat
                    </button>
                </div>
            </div>` : ''}
        </div>

        <div class="post-body">
            <div class="post-title">${esc(post.title)}</div>
            <div class="post-text">${esc(post.content)}</div>
        </div>

        ${post.image ? `<img class="post-image" src="${post.image}" alt="" onclick="openImageFull('${post.image}')">` : ''}

        <div class="post-actions">
            <button class="btn-icon ${post.user_liked ? 'liked' : ''}" id="like-btn-${post.id}"
                    onclick="toggleLike(${post.id})">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="${post.user_liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                Líbí se
            </button>
            <button class="like-count-btn" id="like-count-${post.id}" onclick="showLikesModal(${post.id})">
                ${post.like_count} ${pluralLike(post.like_count)}
            </button>
            <span class="spacer"></span>
            <button class="btn-icon" onclick="toggleComments(${post.id})">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                ${post.comment_count}
            </button>
        </div>

        <div class="comments-section hidden" id="comments-section-${post.id}">
            <div class="comments-body" id="comments-body-${post.id}"></div>
        </div>
    `;

    return el;
}

function togglePostMenu(postId, e) {
    e.stopPropagation();
    document.querySelectorAll('.post-options-menu').forEach(m => {
        if (m.id !== `post-menu-${postId}`) m.classList.add('hidden');
    });
    document.getElementById(`post-menu-${postId}`).classList.toggle('hidden');
}

document.addEventListener('click', () => {
    document.querySelectorAll('.post-options-menu').forEach(m => m.classList.add('hidden'));
});

async function openEditPostModal(postId) {
    const card = document.getElementById(`post-${postId}`);
    const title   = card.querySelector('.post-title')?.textContent || '';
    const content = card.querySelector('.post-text')?.textContent  || '';
    const imgEl   = card.querySelector('.post-image');

    document.getElementById('edit-post-id').value       = postId;
    document.getElementById('edit-post-title').value    = title;
    document.getElementById('edit-post-content').value  = content;
    document.getElementById('edit-post-error').textContent = '';
    document.getElementById('edit-post-image-cropped').value  = '';
    document.getElementById('edit-post-remove-image').value   = '0';

    const previewWrap = document.getElementById('edit-post-img-preview-wrap');
    const previewImg  = document.getElementById('edit-post-img-preview');

    if (imgEl) {
        previewImg.src = imgEl.src;
        previewWrap.classList.remove('hidden');
    } else {
        previewWrap.classList.add('hidden');
    }

    document.getElementById('edit-post-modal').classList.remove('hidden');
}

function closeEditPostModal(e) {
    if (!e || e.target.id === 'edit-post-modal' || e.target.classList.contains('modal-close')) {
        document.getElementById('edit-post-modal').classList.add('hidden');
    }
}

async function saveEditedPost() {
    const postId   = document.getElementById('edit-post-id').value;
    const title    = document.getElementById('edit-post-title').value.trim();
    const content  = document.getElementById('edit-post-content').value.trim();
    const croppedB64 = document.getElementById('edit-post-image-cropped').value;
    const removeImg  = document.getElementById('edit-post-remove-image').value;
    const errEl    = document.getElementById('edit-post-error');
    errEl.textContent = '';

    if (!title || !content) { errEl.textContent = 'Nadpis ani text nesmí být prázdné.'; return; }

    const form = new FormData();
    form.append('title',   title);
    form.append('content', content);
    if (removeImg === '1') form.append('removeImage', '1');
    if (croppedB64) form.append('image', base64ToBlob(croppedB64), 'post.jpg');

    const data = await apiFetch(`/api/posts/${postId}`, { method: 'PUT', body: form });
    if (data?.success) {
        closeEditPostModal();
        showToast('Příspěvek upraven!', 'success');
        loadWall();
    } else {
        errEl.textContent = data?.message || 'Chyba při ukládání.';
    }
}

async function deletePost(postId) {
    if (!confirm('Opravdu chceš smazat tento příspěvek?')) return;
    const data = await apiFetch(`/api/posts/${postId}`, { method: 'DELETE' });
    if (data?.success) {
        document.getElementById(`post-${postId}`)?.remove();
        showToast('Příspěvek smazán.', 'success');
    }
}

function openImageFull(src) {
    const overlay = document.createElement('div');
    overlay.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,.92);z-index:500;display:flex;align-items:center;justify-content:center;cursor:zoom-out;`;
    overlay.innerHTML = `<img src="${src}" style="max-width:96vw;max-height:96vh;object-fit:contain;border-radius:8px;">`;
    overlay.addEventListener('click', () => overlay.remove());
    document.body.appendChild(overlay);
}


function toggleComments(postId) {
    const section = document.getElementById(`comments-section-${postId}`);
    const body    = document.getElementById(`comments-body-${postId}`);
    if (section.classList.contains('hidden')) {
        section.classList.remove('hidden');
        loadComments(postId, body);
    } else {
        section.classList.add('hidden');
    }
}

async function loadComments(postId, container) {
    container.innerHTML = spinner();
    const comments = await apiFetch(`/api/posts/${postId}/comments`);

    let html = `
        <div class="comment-input-row">
            <input type="text" id="comment-input-${postId}" placeholder="Napiš komentář...">
            <button onclick="submitComment(${postId})">Odeslat</button>
        </div>
    `;

    if (!comments?.length) {
        html += `<div class="empty-state" style="padding:.75rem;font-size:.82rem">Zatím žádné komentáře.</div>`;
    } else {
        html += comments.map(c => `
            <div class="comment-item">
                ${avatarHtml(c, 30)}
                <div class="comment-bubble">
                    <div class="comment-bubble-top">
                        <span class="comment-name" onclick="navigate('user-detail', ${c.author_id})">${esc(c.first_name)} ${esc(c.last_name)}</span>
                        <span class="comment-date">${formatDate(c.created_at)}</span>
                    </div>
                    <div class="comment-text">${esc(c.text)}</div>
                </div>
            </div>
        `).join('');
    }

    container.innerHTML = html;
    document.getElementById(`comment-input-${postId}`)?.addEventListener('keydown', e => {
        if (e.key === 'Enter') submitComment(postId);
    });
}

async function submitComment(postId) {
    const input = document.getElementById(`comment-input-${postId}`);
    const text  = input.value.trim();
    if (!text) return;

    const data = await apiFetch(`/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
    });

    if (data?.success) {
        input.value = '';
        await loadComments(postId, document.getElementById(`comments-body-${postId}`));
    }
}


async function toggleLike(postId) {
    const data    = await apiFetch(`/api/posts/${postId}/like`, { method: 'POST' });
    const btn     = document.getElementById(`like-btn-${postId}`);
    const countEl = document.getElementById(`like-count-${postId}`);
    if (!data) return;

    btn.classList.toggle('liked', data.liked);
    // Update heart fill
    const heartPath = btn.querySelector('path');
    if (heartPath) heartPath.setAttribute('fill', data.liked ? 'currentColor' : 'none');
    if (countEl) countEl.textContent = `${data.count} ${pluralLike(data.count)}`;
}

async function showLikesModal(postId) {
    const modal = document.getElementById('likes-modal');
    const list  = document.getElementById('likes-list');
    modal.classList.remove('hidden');
    list.innerHTML = spinner();

    const likes = await apiFetch(`/api/posts/${postId}/likes`);
    if (!likes?.length) {
        list.innerHTML = `<div class="empty-state">Ještě nikdo.</div>`;
        return;
    }
    list.innerHTML = likes.map(l => `
        <div class="like-item" onclick="navigate('user-detail', ${l.id}); closeLikesModal()">
            ${avatarHtml(l, 36)}
            <div>
                <div class="like-name">${esc(l.first_name)} ${esc(l.last_name)}</div>
                <div class="like-date">${formatDate(l.created_at)}</div>
            </div>
        </div>
    `).join('');
}

function closeLikesModal(e) {
    if (!e || e.target.id === 'likes-modal' || e.target.classList.contains('modal-close')) {
        document.getElementById('likes-modal').classList.add('hidden');
    }
}



async function loadUsers() {
    const grid    = document.getElementById('users-grid');
    const countEl = document.getElementById('user-count');
    grid.innerHTML = spinner();

    allUsers = await apiFetch('/api/users') || [];
    countEl.textContent = `${allUsers.length} členů`;
    renderUsersGrid(allUsers);
}

function filterUsers() {
    const q = document.getElementById('user-search').value.toLowerCase();
    const filtered = allUsers.filter(u =>
        `${u.first_name} ${u.last_name}`.toLowerCase().includes(q)
    );
    renderUsersGrid(filtered);
}

function renderUsersGrid(users) {
    const grid = document.getElementById('users-grid');
    if (!users.length) { grid.innerHTML = emptyState('Nikdo nenalezen.'); return; }
    grid.innerHTML = '';
    users.forEach((u, i) => {
        const card = document.createElement('div');
        card.className = 'user-card';
        card.style.animationDelay = `${i * 25}ms`;
        card.onclick = () => navigate('user-detail', u.id);
        const genderLabel = { male: 'Muž', female: 'Žena', other: 'Jiné' }[u.gender] || '';
        card.innerHTML = `
            ${avatarHtml(u, 70, 'user-card')}
            <div class="user-card-name">${esc(u.last_name)} ${esc(u.first_name)}</div>
            <div class="user-card-meta">${u.age} let · ${genderLabel}</div>
        `;
        grid.appendChild(card);
    });
}


async function loadUserDetail(userId) {
    if (!userId) return;
    const content = document.getElementById('user-detail-content');
    content.innerHTML = spinner();

    const [user, posts] = await Promise.all([
        apiFetch(`/api/users/${userId}`),
        apiFetch(`/api/users/${userId}/posts`)
    ]);

    if (!user) { content.innerHTML = emptyState('Uživatel nenalezen.'); return; }

    const genderLabel   = { male: 'Muž', female: 'Žena', other: 'Jiné' }[user.gender] || '';
    const isCurrentUser = currentUser && user.id === currentUser.id;

    content.innerHTML = `
        <button class="back-btn" onclick="navigate('users')">← Zpět</button>

        <div class="user-detail-hero">
            ${avatarHtml(user, 96, 'detail')}
            <div class="detail-info">
                <h2>${esc(user.first_name)} ${esc(user.last_name)}</h2>
                ${user.bio ? `<p class="detail-bio">${esc(user.bio)}</p>` : ''}
                <div class="detail-badges">
                    <span class="detail-badge">${user.age} let</span>
                    <span class="detail-badge">${genderLabel}</span>
                    <span class="detail-badge">Od ${formatDateShort(user.created_at)}</span>
                </div>
                <div class="follow-stats">
                    <div class="follow-stat" onclick="showFollowModal(${user.id}, 'followers')">
                        <span class="follow-stat-n" id="followers-count">${user.followers}</span>
                        <span class="follow-stat-label">sledovatelů</span>
                    </div>
                    <div class="follow-stat" onclick="showFollowModal(${user.id}, 'following')">
                        <span class="follow-stat-n" id="following-count">${user.following}</span>
                        <span class="follow-stat-label">sleduje</span>
                    </div>
                </div>
                <div class="profile-actions">
                    ${isCurrentUser
                        ? `<button class="btn btn-outline btn-sm" onclick="navigate('profile')">Upravit profil</button>`
                        : `
                        <button class="btn-follow ${user.is_following ? 'following' : ''}" id="follow-btn-${user.id}"
                                onclick="toggleFollow(${user.id})">
                            ${user.is_following ? 'Sleduješ' : '+ Sledovat'}
                        </button>
                        <button class="btn btn-outline btn-sm" onclick="openDmWith(${user.id})">
                            Napsat zprávu
                        </button>
                        `
                    }
                </div>
            </div>
        </div>

        <div class="detail-section">
            <div class="detail-section-title">Příspěvky (${posts?.length || 0})</div>
            <div id="user-own-posts">
                ${!posts?.length ? emptyState('Žádné příspěvky.') : ''}
            </div>
        </div>
    `;

    if (posts?.length) {
        const container = document.getElementById('user-own-posts');
        posts.forEach(p => container.appendChild(renderPostCard(p, false)));
    }
}

async function toggleFollow(userId) {
    const data = await apiFetch(`/api/users/${userId}/follow`, { method: 'POST' });
    if (!data?.success) return;

    const btn = document.getElementById(`follow-btn-${userId}`);
    if (btn) {
        btn.classList.toggle('following', data.following);
        btn.textContent = data.following ? 'Sleduješ' : '+ Sledovat';
    }

    // Update counts
    const followersEl = document.getElementById('followers-count');
    if (followersEl) {
        const current = parseInt(followersEl.textContent) || 0;
        followersEl.textContent = data.following ? current + 1 : Math.max(0, current - 1);
    }

    showToast(data.following ? 'Začínáš sledovat uživatele.' : 'Přestal jsi sledovat uživatele.', 'info');
}

async function showFollowModal(userId, type) {
    const modal     = document.getElementById('follow-modal');
    const titleEl   = document.getElementById('follow-modal-title');
    const listEl    = document.getElementById('follow-list');

    titleEl.textContent = type === 'followers' ? 'Sledovatelé' : 'Sleduje';
    modal.classList.remove('hidden');
    listEl.innerHTML = spinner();

    const rows = await apiFetch(`/api/users/${userId}/${type}`) || [];
    if (!rows.length) {
        listEl.innerHTML = `<div class="empty-state" style="padding:1.5rem">Nikdo zatím.</div>`;
        return;
    }
    listEl.innerHTML = rows.map(u => `
        <div class="follow-user-item" onclick="closeFollowModal(); navigate('user-detail', ${u.id})">
            ${avatarHtml(u, 36)}
            <div>
                <div class="follow-name">${esc(u.first_name)} ${esc(u.last_name)}</div>
            </div>
        </div>
    `).join('');
}

function closeFollowModal(e) {
    if (!e || e.target.id === 'follow-modal' || e.target.classList.contains('modal-close')) {
        document.getElementById('follow-modal').classList.add('hidden');
    }
}

// ══════════════════════════════════════════════════════════════════════════
// 14. PROFILE (vlastní)
// ══════════════════════════════════════════════════════════════════════════

async function loadProfile() {
    const content = document.getElementById('profile-content');
    content.innerHTML = spinner();

    const [user, posts] = await Promise.all([
        apiFetch(`/api/users/${currentUser.id}`),
        apiFetch(`/api/users/${currentUser.id}/posts`)
    ]);

    const genderLabel = { male: 'Muž', female: 'Žena', other: 'Jiné' }[user.gender] || '';

    content.innerHTML = `
        <div class="user-detail-hero">
            ${avatarHtml(user, 96, 'detail')}
            <div class="detail-info">
                <h2>${esc(user.first_name)} ${esc(user.last_name)}</h2>
                <div style="color:var(--text-dim);font-size:.8rem;margin-bottom:.25rem">@${esc(user.username || '')}</div>
                ${user.bio ? `<p class="detail-bio">${esc(user.bio)}</p>` : ''}
                <div class="detail-badges">
                    <span class="detail-badge">${user.age} let</span>
                    <span class="detail-badge">${genderLabel}</span>
                    <span class="detail-badge">Od ${formatDateShort(user.created_at)}</span>
                </div>
                <div class="follow-stats">
                    <div class="follow-stat" onclick="showFollowModal(${user.id}, 'followers')">
                        <span class="follow-stat-n">${user.followers}</span>
                        <span class="follow-stat-label">sledovatelů</span>
                    </div>
                    <div class="follow-stat" onclick="showFollowModal(${user.id}, 'following')">
                        <span class="follow-stat-n">${user.following}</span>
                        <span class="follow-stat-label">sleduje</span>
                    </div>
                </div>
                <div class="profile-actions">
                    <button class="btn btn-outline btn-sm" onclick="toggleProfileEdit()">Upravit profil</button>
                </div>
            </div>
        </div>

        <div class="profile-edit-section hidden" id="profile-edit-section">
            <h3 style="font-size:1rem;font-weight:700">Upravit profil</h3>
            <div class="form-row">
                <div class="form-group">
                    <label>Jméno</label>
                    <input type="text" id="profile-firstname" value="${esc(user.first_name)}">
                </div>
                <div class="form-group">
                    <label>Příjmení</label>
                    <input type="text" id="profile-lastname" value="${esc(user.last_name)}">
                </div>
            </div>
            <div class="form-group">
                <label>Bio</label>
                <textarea id="profile-bio" rows="3" placeholder="Pár slov o sobě...">${esc(user.bio || '')}</textarea>
            </div>
            <div class="form-row">
                <div class="form-group">
                    <label>Věk</label>
                    <input type="number" id="profile-age" value="${user.age}" min="13" max="120">
                </div>
                <div class="form-group">
                    <label>Pohlaví</label>
                    <select id="profile-gender">
                        <option value="male"   ${user.gender==='male'   ? 'selected':''}>Muž</option>
                        <option value="female" ${user.gender==='female' ? 'selected':''}>Žena</option>
                        <option value="other"  ${user.gender==='other'  ? 'selected':''}>Jiné</option>
                    </select>
                </div>
            </div>
            <div class="form-group">
                <label>Profilová fotografie</label>
                <div class="file-upload-area" onclick="document.getElementById('profile-avatar-raw').click()">
                    <div class="file-upload-preview" id="profile-avatar-preview">
                        ${user.avatar
                            ? `<img src="${user.avatar}" alt="">`
                            : `<span class="upload-icon"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg></span><span>Klikni pro změnu</span>`
                        }
                    </div>
                </div>
                <input type="file" id="profile-avatar-raw" accept="image/*" style="display:none"
                       onchange="openCropper(this, 'profile-avatar-cropped', 'profile-avatar-preview', 1)">
                <input type="hidden" id="profile-avatar-cropped">
            </div>
            <hr style="border:none;border-top:1px solid var(--border)">
            <h3 style="font-size:.95rem;font-weight:700">Změna hesla</h3>
            <div class="form-group">
                <label>Aktuální heslo</label>
                <input type="password" id="profile-current-pw" placeholder="Vyplň pouze při změně hesla">
            </div>
            <div class="form-group">
                <label>Nové heslo <small>(min. 6 znaků)</small></label>
                <input type="password" id="profile-new-pw" placeholder="Nechej prázdné pro zachování">
            </div>
            <div class="error-msg" id="profile-error"></div>
            <div style="display:flex;gap:.5rem;flex-wrap:wrap">
                <button class="btn btn-primary" onclick="saveProfile()">Uložit změny</button>
                <button class="btn btn-ghost" onclick="toggleProfileEdit()">Zrušit</button>
            </div>
        </div>

        <div class="detail-section">
            <div class="detail-section-title">Moje příspěvky (${posts?.length || 0})</div>
            <div id="profile-posts">
                ${!posts?.length ? emptyState('Zatím žádné příspěvky.') : ''}
            </div>
        </div>
    `;

    if (posts?.length) {
        const container = document.getElementById('profile-posts');
        posts.forEach(p => container.appendChild(renderPostCard(p, false)));
    }
}

function toggleProfileEdit() {
    document.getElementById('profile-edit-section').classList.toggle('hidden');
}

async function saveProfile() {
    const firstName   = document.getElementById('profile-firstname').value.trim();
    const lastName    = document.getElementById('profile-lastname').value.trim();
    const bio         = document.getElementById('profile-bio').value.trim();
    const age         = document.getElementById('profile-age').value;
    const gender      = document.getElementById('profile-gender').value;
    const currentPw   = document.getElementById('profile-current-pw').value;
    const newPw       = document.getElementById('profile-new-pw').value;
    const croppedB64  = document.getElementById('profile-avatar-cropped').value;
    const errEl       = document.getElementById('profile-error');
    errEl.textContent = '';

    const form = new FormData();
    form.append('firstName', firstName);
    form.append('lastName',  lastName);
    form.append('bio',       bio);
    form.append('age',       age);
    form.append('gender',    gender);
    if (currentPw) form.append('currentPassword', currentPw);
    if (newPw)     form.append('newPassword',     newPw);
    if (croppedB64) form.append('avatar', base64ToBlob(croppedB64), 'avatar.jpg');

    const data = await apiFetch('/api/profile', { method: 'PUT', body: form });
    if (data?.success) {
        currentUser = data.user;
        renderUserChip();
        showToast('Profil uložen!', 'success');
        loadProfile();
    } else {
        errEl.textContent = data?.message || 'Chyba při ukládání.';
    }
}

// ══════════════════════════════════════════════════════════════════════════
// 15. MESSAGES — DMs
// ══════════════════════════════════════════════════════════════════════════

async function loadMessages() {
    if (activeConvTab === 'dm') {
        await loadDmConversations();
    } else {
        await loadGroupConversations();
    }

    if (!dmPollInterval) {
        dmPollInterval = setInterval(async () => {
            if (activeConvTab === 'dm') {
                if (activeChatUserId) await loadChatMessages(activeChatUserId, false);
                await loadDmConversations(true);
            } else {
                if (activeGroupId) await loadGroupMessages(activeGroupId, false);
            }
        }, 4000);
    }
}

async function loadDmConversations(silent = false) {
    const list = document.getElementById('conversations-list');
    if (!silent) list.innerHTML = spinner();

    const convs = await apiFetch('/api/conversations') || [];

    list.innerHTML = '';
    if (!convs.length) {
        list.innerHTML = `<div class="empty-state" style="padding:2rem;font-size:.83rem">Začni novou konverzaci!</div>`;
    } else {
        convs.forEach(c => list.appendChild(renderConvItem(c)));
    }
}

function renderConvItem(conv) {
    const el = document.createElement('div');
    el.className = 'conv-item';
    el.id = `conv-item-${conv.id}`;
    if (conv.id === activeChatUserId) el.classList.add('active');

    let preview = '';
    if (conv.last_image && !conv.last_message) preview = 'Fotka';
    else if (conv.last_sender_id === currentUser.id) preview = `Ty: ${esc(conv.last_message || '')}`;
    else preview = esc(conv.last_message || '');

    el.innerHTML = `
        ${avatarHtml(conv, 42, 'conv')}
        <div class="conv-info">
            <div class="conv-name">${esc(conv.first_name)} ${esc(conv.last_name)}</div>
            <div class="conv-last-msg">${preview}</div>
        </div>
        ${conv.unread > 0 ? `<span class="conv-unread">${conv.unread}</span>` : ''}
    `;
    el.onclick = () => openChat(conv);
    return el;
}

async function openChat(user) {
    activeChatUserId = user.id;
    activeGroupId = null;

    document.querySelectorAll('.conv-item').forEach(el => el.classList.remove('active'));
    document.getElementById(`conv-item-${user.id}`)?.classList.add('active');

    document.getElementById('chat-empty').classList.add('hidden');
    document.getElementById('chat-active').classList.remove('hidden');

    document.getElementById('chat-topbar').innerHTML = `
        ${avatarHtml(user, 34, 'chat-topbar')}
        <span class="chat-topbar-name">${esc(user.first_name)} ${esc(user.last_name)}</span>
    `;

    const input = document.getElementById('chat-input');
    input.onkeydown = e => { if (e.key === 'Enter') sendMessage(); };
    input.focus();

    await loadChatMessages(user.id, true);
}

async function loadChatMessages(userId, scrollToBottom = true) {
    const container = document.getElementById('chat-messages');
    if (!container) return;

    const msgs = await apiFetch(`/api/messages/${userId}`) || [];
    const existing = container.querySelectorAll('.msg-row').length;
    if (existing === msgs.length && !scrollToBottom) return;

    container.innerHTML = '';

    if (!msgs.length) {
        container.innerHTML = `<div class="empty-state" style="font-size:.83rem">Začni konverzaci!</div>`;
    } else {
        msgs.forEach(m => {
            const isMine = m.sender_id === currentUser.id;
            const row    = document.createElement('div');
            row.className = `msg-row ${isMine ? 'mine' : 'theirs'}`;

            let content = '';
            if (m.image) {
                content += `<img class="msg-img" src="${m.image}" alt="" onclick="openImageFull('${m.image}')">`;
            }
            if (m.content) {
                content += `<div class="msg-bubble">${esc(m.content)}</div>`;
            }

            row.innerHTML = `
                <div>
                    ${content}
                    <div class="msg-time">${formatTime(m.created_at)}</div>
                </div>
            `;
            container.appendChild(row);
        });
    }

    if (scrollToBottom) container.scrollTop = container.scrollHeight;
    refreshUnreadBadge();
}

async function sendMessage() {
    if (!activeChatUserId && !activeGroupId) return;

    const input   = document.getElementById('chat-input');
    const content = input.value.trim();
    if (!content) return;

    input.value = '';

    if (activeGroupId) {
        const form = new FormData();
        form.append('content', content);
        await apiFetch(`/api/groups/${activeGroupId}/messages`, { method: 'POST', body: form });
        await loadGroupMessages(activeGroupId, true);
    } else {
        const data = await apiFetch(`/api/messages/${activeChatUserId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content })
        });
        if (data?.success) await loadChatMessages(activeChatUserId, true);
    }
}

async function sendImageMessage(inputEl) {
    const file = inputEl.files[0];
    if (!file || (!activeChatUserId && !activeGroupId)) return;

    const form = new FormData();
    form.append('image', file, file.name);
    inputEl.value = '';

    if (activeGroupId) {
        await apiFetch(`/api/groups/${activeGroupId}/messages`, { method: 'POST', body: form });
        await loadGroupMessages(activeGroupId, true);
    } else {
        const data = await apiFetch(`/api/messages/${activeChatUserId}`, { method: 'POST', body: form });
        if (data?.success) await loadChatMessages(activeChatUserId, true);
    }
}

async function openDmWith(userId) {
    navigate('messages');
    await new Promise(r => setTimeout(r, 400));
    const user = allUsers.find(u => u.id === userId) || await apiFetch(`/api/users/${userId}`);
    if (user) openChat(user);
}

function openNewConvModal() {
    document.getElementById('new-conv-modal').classList.remove('hidden');
    document.getElementById('new-conv-search').value = '';
    document.getElementById('new-conv-results').innerHTML = '';
    setTimeout(() => document.getElementById('new-conv-search').focus(), 100);
}

function closeNewConvModal(e) {
    if (!e || e.target.id === 'new-conv-modal' || e.target.classList.contains('modal-close')) {
        document.getElementById('new-conv-modal').classList.add('hidden');
    }
}

async function searchUsersForConv() {
    const q = document.getElementById('new-conv-search').value.toLowerCase().trim();
    const results = document.getElementById('new-conv-results');
    if (!q) { results.innerHTML = ''; return; }

    if (!allUsers.length) allUsers = await apiFetch('/api/users') || [];

    const matches = allUsers
        .filter(u => u.id !== currentUser.id &&
            `${u.first_name} ${u.last_name}`.toLowerCase().includes(q))
        .slice(0, 8);

    if (!matches.length) {
        results.innerHTML = `<div class="empty-state" style="padding:1rem;font-size:.83rem">Nikdo nenalezen.</div>`;
        return;
    }

    results.innerHTML = matches.map(u => `
        <div class="new-conv-user-item" onclick="startNewConv(${u.id})">
            ${avatarHtml(u, 36, 'new-conv')}
            <span style="font-weight:600;font-size:.88rem">${esc(u.first_name)} ${esc(u.last_name)}</span>
        </div>
    `).join('');
}

function startNewConv(userId) {
    closeNewConvModal();
    const user = allUsers.find(u => u.id === userId);
    if (user) openChat(user);
}

// ══════════════════════════════════════════════════════════════════════════
// 16. GROUP CHATS
// ══════════════════════════════════════════════════════════════════════════

function switchConvTab(tab) {
    activeConvTab = tab;
    document.getElementById('tab-dm').classList.toggle('active', tab === 'dm');
    document.getElementById('tab-groups').classList.toggle('active', tab === 'groups');

    if (tab === 'dm') {
        loadDmConversations();
    } else {
        loadGroupConversations();
    }
}

async function loadGroupConversations() {
    const list = document.getElementById('conversations-list');
    list.innerHTML = `
        <div style="padding:.5rem 1rem">
            <button class="btn btn-sm btn-outline w-full" onclick="openNewGroupModal()" style="margin-bottom:.5rem">+ Nová skupina</button>
        </div>
    `;

    groupList = await apiFetch('/api/groups') || [];

    if (!groupList.length) {
        list.innerHTML += `<div class="empty-state" style="padding:1.5rem;font-size:.83rem">Zatím žádné skupiny.</div>`;
        return;
    }

    groupList.forEach(g => list.appendChild(renderGroupItem(g)));
}

function renderGroupItem(group) {
    const el = document.createElement('div');
    el.className = 'conv-item';
    el.id = `group-item-${group.id}`;
    if (group.id === activeGroupId) el.classList.add('active');

    el.innerHTML = `
        <div style="width:42px;height:42px;border-radius:50%;background:var(--bg4);border:1px solid var(--border);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:.85rem;color:var(--accent);flex-shrink:0">
            ${group.avatar ? `<img src="${group.avatar}" style="width:100%;height:100%;border-radius:50%;object-fit:cover">` : esc(group.name[0]).toUpperCase()}
        </div>
        <div class="conv-info">
            <div class="conv-name">${esc(group.name)}</div>
            <div class="conv-last-msg">${group.member_count} členů</div>
        </div>
        <span class="group-badge">skupina</span>
    `;
    el.onclick = () => openGroupChat(group);
    return el;
}

async function openGroupChat(group) {
    activeGroupId    = group.id;
    activeChatUserId = null;

    document.querySelectorAll('.conv-item').forEach(el => el.classList.remove('active'));
    document.getElementById(`group-item-${group.id}`)?.classList.add('active');

    document.getElementById('chat-empty').classList.add('hidden');
    document.getElementById('chat-active').classList.remove('hidden');

    // Members list for topbar
    const members = await apiFetch(`/api/groups/${group.id}/members`) || [];
    const memberNames = members.map(m => esc(m.first_name)).join(', ');
    const isOwner = members.find(m => m.user_id === currentUser?.id || m.id === currentUser?.id);

    document.getElementById('chat-topbar').innerHTML = `
        <div style="width:34px;height:34px;border-radius:50%;background:var(--bg4);border:1px solid var(--border);display:flex;align-items:center;justify-content:center;font-weight:700;color:var(--accent);font-size:.85rem;flex-shrink:0">
            ${group.avatar ? `<img src="${group.avatar}" style="width:100%;height:100%;border-radius:50%;object-fit:cover">` : esc(group.name[0]).toUpperCase()}
        </div>
        <div style="flex:1;min-width:0">
            <div class="chat-topbar-name">${esc(group.name)}</div>
            <div style="font-size:.7rem;color:var(--text-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${memberNames}</div>
        </div>
        <button class="btn btn-ghost btn-sm" onclick="leaveGroup(${group.id})" style="font-size:.72rem;color:var(--text-dim)">Odejít</button>
    `;

    const input = document.getElementById('chat-input');
    input.onkeydown = e => { if (e.key === 'Enter') sendMessage(); };
    input.focus();

    await loadGroupMessages(group.id, true);
}

async function loadGroupMessages(groupId, scrollToBottom = true) {
    const container = document.getElementById('chat-messages');
    if (!container) return;

    const msgs = await apiFetch(`/api/groups/${groupId}/messages`) || [];
    const existing = container.querySelectorAll('.msg-row').length;
    if (existing === msgs.length && !scrollToBottom) return;

    container.innerHTML = '';

    if (!msgs.length) {
        container.innerHTML = `<div class="empty-state" style="font-size:.83rem">Nikdo zatím nic nenapsal!</div>`;
    } else {
        msgs.forEach(m => {
            const isMine = m.sender_id === currentUser.id;
            const row    = document.createElement('div');
            row.className = `msg-row ${isMine ? 'mine' : 'theirs'}`;

            let content = '';
            if (!isMine) {
                content += `<div>${avatarHtml(m, 26, 'gm')}</div>`;
            }

            let msgContent = '';
            if (!isMine) msgContent += `<div class="msg-sender-name">${esc(m.first_name)}</div>`;
            if (m.image) msgContent += `<img class="msg-img" src="${m.image}" alt="" onclick="openImageFull('${m.image}')">`;
            if (m.content) msgContent += `<div class="msg-bubble">${esc(m.content)}</div>`;
            msgContent += `<div class="msg-time">${formatTime(m.created_at)}</div>`;

            row.innerHTML = `${content}<div>${msgContent}</div>`;
            container.appendChild(row);
        });
    }

    if (scrollToBottom) container.scrollTop = container.scrollHeight;
}

async function leaveGroup(groupId) {
    if (!confirm('Opravdu chceš opustit tuto skupinu?')) return;
    const data = await apiFetch(`/api/groups/${groupId}/leave`, { method: 'DELETE' });
    if (data?.success) {
        activeGroupId = null;
        document.getElementById('chat-empty').classList.remove('hidden');
        document.getElementById('chat-active').classList.add('hidden');
        showToast('Opustil jsi skupinu.', 'info');
        loadGroupConversations();
    }
}

function openNewGroupModal() {
    document.getElementById('new-group-modal').classList.remove('hidden');
    document.getElementById('new-group-name').value = '';
    document.getElementById('group-member-search').value = '';
    document.getElementById('new-group-error').textContent = '';
    document.getElementById('group-members-list').innerHTML = '';
    setTimeout(() => document.getElementById('new-group-name').focus(), 100);
}

function closeNewGroupModal(e) {
    if (!e || e.target.id === 'new-group-modal' || e.target.classList.contains('modal-close')) {
        document.getElementById('new-group-modal').classList.add('hidden');
    }
}

async function searchForGroupMembers() {
    const q = document.getElementById('group-member-search').value.toLowerCase().trim();
    const listEl = document.getElementById('group-members-list');

    if (!allUsers.length) allUsers = await apiFetch('/api/users') || [];

    const matches = allUsers
        .filter(u => u.id !== currentUser.id &&
            `${u.first_name} ${u.last_name}`.toLowerCase().includes(q || 'a'))
        .slice(0, 20);

    listEl.innerHTML = matches.map(u => `
        <label class="member-check-item">
            <input type="checkbox" value="${u.id}" class="group-member-cb">
            ${avatarHtml(u, 30)}
            <span class="member-check-label">${esc(u.first_name)} ${esc(u.last_name)}</span>
        </label>
    `).join('');
}

async function createGroup() {
    const name    = document.getElementById('new-group-name').value.trim();
    const errEl   = document.getElementById('new-group-error');
    errEl.textContent = '';

    if (!name) { errEl.textContent = 'Název skupiny je povinný.'; return; }

    const checked = Array.from(document.querySelectorAll('.group-member-cb:checked')).map(cb => parseInt(cb.value));

    const form = new FormData();
    form.append('name', name);
    form.append('members', JSON.stringify(checked));

    const data = await apiFetch('/api/groups', { method: 'POST', body: form });
    if (data?.success) {
        closeNewGroupModal();
        showToast('Skupina vytvořena!', 'success');
        await loadGroupConversations();
        // Open the new group
        const newGroup = groupList.find(g => g.id === data.id) || { id: data.id, name };
        if (newGroup) openGroupChat(newGroup);
    } else {
        errEl.textContent = 'Chyba při vytváření skupiny.';
    }
}

// ══════════════════════════════════════════════════════════════════════════
// Unread badge
// ══════════════════════════════════════════════════════════════════════════

function startUnreadPoll() {
    refreshUnreadBadge();
    unreadPollInterval = setInterval(refreshUnreadBadge, 15000);
}

async function refreshUnreadBadge() {
    const data  = await apiFetch('/api/messages/unread/count');
    const badge = document.getElementById('dm-badge');
    if (!badge) return;
    if (data?.count > 0) {
        badge.textContent = data.count > 99 ? '99+' : data.count;
        badge.classList.remove('hidden');
    } else {
        badge.classList.add('hidden');
    }
}

// ══════════════════════════════════════════════════════════════════════════
// 17. HELPERS & UTILITIES
// ══════════════════════════════════════════════════════════════════════════

async function apiFetch(url, opts = {}) {
    try {
        const res = await fetch(url, opts);
        if (!res.ok) return null;
        return res.json();
    } catch {
        return null;
    }
}

function avatarHtml(user, size = 40, prefix = 'post') {
    const style = `width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;flex-shrink:0;`;
    if (user.avatar) {
        return `<img class="${prefix}-avatar" src="${user.avatar}" alt="" style="${style}">`;
    }
    const ini = ((user.first_name?.[0] || '') + (user.last_name?.[0] || '')).toUpperCase() || '?';
    const fontSize = Math.max(10, size * 0.32);
    return `<div class="${prefix}-avatar-placeholder"
                 style="${style}background:linear-gradient(135deg,var(--blue-dark),var(--purple-dark));color:#fff;font-size:${fontSize}px;
                         font-weight:700;display:flex;align-items:center;justify-content:center;">
                ${ini}
            </div>`;
}

function base64ToBlob(dataUrl) {
    const [header, data] = dataUrl.split(',');
    const mime = header.match(/:(.*?);/)[1];
    const binary = atob(data);
    const arr    = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
    return new Blob([arr], { type: mime });
}

function esc(str) {
    if (!str) return '';
    return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function formatDate(raw) {
    if (!raw) return '';
    const d   = new Date(raw);
    const now = new Date();
    const diff = (now - d) / 1000;
    if (diff < 60)   return 'Právě teď';
    if (diff < 3600) return `${Math.floor(diff / 60)} min`;
    if (diff < 86400 && d.getDate() === now.getDate()) {
        return d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('cs-CZ', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatTime(raw) {
    if (!raw) return '';
    return new Date(raw).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
}

function formatDateShort(raw) {
    if (!raw) return '';
    return new Date(raw).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' });
}

function pluralLike(n) {
    if (n === 1)           return 'like';
    if (n >= 2 && n <= 4) return 'lajky';
    return 'lajků';
}

function spinner() {
    return `<div class="spinner"><div class="spin"></div></div>`;
}

function emptyState(msg) {
    return `<div class="empty-state">${msg}</div>`;
}

function showToast(msg, type = 'success') {
    let container = document.querySelector('.toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = msg;
    container.appendChild(toast);
    setTimeout(() => toast.classList.add('fade-out'), 3000);
    setTimeout(() => toast.remove(), 3500);
}
