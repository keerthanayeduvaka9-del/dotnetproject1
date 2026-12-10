(() => {
  const accountSlots = document.querySelectorAll("[data-account-nav]");
  const signInLinks = document.querySelectorAll("[data-sign-in-link]");
  const nameFields = document.querySelectorAll("[data-account-name]");
  const initialsFields = document.querySelectorAll("[data-account-initials]");
  const signOutButtons = document.querySelectorAll("[data-sign-out]");
  const statusFields = document.querySelectorAll("[data-account-status]");
  const authenticatedNavigation = document.querySelectorAll("[data-authenticated-nav]");
  const authenticatedOnly = document.querySelectorAll("[data-authenticated-only]");
  const isPublicLanding = document.body.hasAttribute("data-public-landing");
  let csrfToken;

  if (!accountSlots.length) return;

  const setStatus = (message) => {
    statusFields.forEach((field) => {
      field.textContent = message;
    });
  };

  const initialsFor = (name) => name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "U";

  const signInUrl = () => {
    const returnUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    return `/login.html?returnUrl=${encodeURIComponent(returnUrl)}`;
  };

  const renderAccount = (account) => {
    const name = account?.name?.trim() || "Your profile";
    const initials = initialsFor(name);

    signInLinks.forEach((link) => {
      link.hidden = true;
    });
    accountSlots.forEach((slot) => {
      slot.hidden = false;
    });
    authenticatedNavigation.forEach((item) => {
      item.hidden = false;
    });
    authenticatedOnly.forEach((item) => {
      item.hidden = false;
    });

    nameFields.forEach((field) => {
      field.textContent = name;
    });
    initialsFields.forEach((field) => {
      field.textContent = initials;
    });
  };

  const renderGuest = () => {
    signInLinks.forEach((link) => {
      link.hidden = false;
    });
    accountSlots.forEach((slot) => {
      slot.hidden = true;
    });
    authenticatedNavigation.forEach((item) => {
      item.hidden = true;
    });
    authenticatedOnly.forEach((item) => {
      item.hidden = true;
    });
  };

  const loadAccount = async () => {
    try {
      const response = await fetch("/api/auth/me", {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });

      if (response.status === 401) {
        if (isPublicLanding) {
          renderGuest();
          return;
        }
        window.location.replace(signInUrl());
        return;
      }

      if (!response.ok) throw new Error("Unable to load your profile.");
      renderAccount(await response.json());
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to load your profile.");
    }
  };

  const getCsrfToken = async () => {
    if (csrfToken) return csrfToken;

    const response = await fetch("/api/auth/csrf", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok || !payload?.token) {
      throw new Error("Unable to prepare a secure sign-out request. Please refresh and try again.");
    }

    csrfToken = payload.token;
    return csrfToken;
  };

  const signOut = async () => {
    signOutButtons.forEach((button) => {
      button.disabled = true;
    });
    setStatus("");

    try {
      const token = await getCsrfToken();
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "X-CSRF-TOKEN": token },
      });

      if (!response.ok) throw new Error("Unable to sign out. Please try again.");
      window.location.assign("/index.html");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to sign out. Please try again.");
      signOutButtons.forEach((button) => {
        button.disabled = false;
      });
    }
  };

  signOutButtons.forEach((button) => {
    button.addEventListener("click", signOut);
  });

  loadAccount();
})();
