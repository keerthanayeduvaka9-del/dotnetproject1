(() => {
  const signInForm = document.querySelector("#signin-form");
  const createForm = document.querySelector("#create-account-form");
  const identifierStep = document.querySelector("#signin-identifier-step");
  const passwordStep = document.querySelector("#signin-password-step");
  const identifier = document.querySelector("#signin-identifier");
  const identifierDisplay = document.querySelector("#signin-identifier-display");
  const password = document.querySelector("#signin-password");
  const status = document.querySelector("#signin-status");
  const createAccountButton = document.querySelector("#create-account-button");
  const googleSignInButton = document.querySelector("#google-signin-button");
  const facebookSignInButton = document.querySelector("#facebook-signin-button");
  const backToSignInButton = document.querySelector("#back-to-signin");
  const changeIdentifierButton = document.querySelector("#change-identifier");
  const forgotPasswordButton = document.querySelector("#forgot-password");
  const createName = document.querySelector("#create-name");
  const createIdentifier = document.querySelector("#create-identifier");
  const createPassword = document.querySelector("#create-password");
  const passwordResetForm = document.querySelector("#password-reset-form");
  const resetRequestStep = document.querySelector("#reset-request-step");
  const resetConfirmStep = document.querySelector("#reset-confirm-step");
  const resetEmail = document.querySelector("#reset-email");
  const resetEmailDisplay = document.querySelector("#reset-email-display");
  const resetOtp = document.querySelector("#reset-otp");
  const resetNewPassword = document.querySelector("#reset-new-password");
  const resetConfirmPassword = document.querySelector("#reset-confirm-password");
  const changeResetEmailButton = document.querySelector("#change-reset-email");
  const resendResetCodeButton = document.querySelector("#resend-reset-code");
  const resetBackToSignInButton = document.querySelector("#reset-back-to-signin");
  const isServerPage = window.location.protocol !== "file:";
  let csrfToken;

  if (!signInForm || !createForm || !identifierStep || !passwordStep || !identifier || !identifierDisplay || !password || !status || !createName || !createIdentifier || !createPassword || !passwordResetForm || !resetRequestStep || !resetConfirmStep || !resetEmail || !resetEmailDisplay || !resetOtp || !resetNewPassword || !resetConfirmPassword) return;

  const returnUrl = () => {
    const fallback = "/home.html";
    const requested = new URLSearchParams(window.location.search).get("returnUrl");
    if (!requested || !requested.startsWith("/") || requested.startsWith("//") || requested.includes("\\")) return fallback;

    try {
      const destination = new URL(requested, window.location.origin);
      const allowedPages = new Set(["/home.html", "/menu.html", "/order.html", "/profile.html"]);
      if (destination.origin !== window.location.origin || !allowedPages.has(destination.pathname.toLowerCase())) return fallback;

      // Browsers preserve the original fragment on the server's redirect to sign-in.
      // Pass a pending cart transfer on to the order page after authentication.
      if (destination.pathname.toLowerCase() === "/order.html" && !destination.hash && window.location.hash.startsWith("#cart-transfer=")) {
        destination.hash = window.location.hash;
      }
      return `${destination.pathname}${destination.search}${destination.hash}`;
    } catch {
      return fallback;
    }
  };

  const setStatus = (message, type = "success") => {
    status.textContent = message;
    status.classList.toggle("is-error", type === "error");
    status.classList.toggle("is-success", type === "success" && Boolean(message));
  };

  const googleError = new URLSearchParams(window.location.search).get("googleError");
  if (googleError) {
    const messages = {
      unavailable: "Google sign-in is not available yet. Please use your email or mobile number to sign in.",
      failed: "Google sign-in could not be completed. Please try again or sign in with your password.",
      existing: "An account already exists for this email. Please sign in with your password.",
    };
    setStatus(messages[googleError] || messages.failed, "error");
  }

  googleSignInButton?.addEventListener("click", () => {
    if (!isServerPage) {
      setStatus("Open the local website to continue with Google.", "error");
      return;
    }
    window.location.assign(`/api/auth/google/start?returnUrl=${encodeURIComponent(returnUrl())}`);
  });

  const facebookError = new URLSearchParams(window.location.search).get("facebookError");
  if (facebookError) {
    const messages = {
      unavailable: "Facebook sign-in is not available yet. Please use another sign-in method.",
      failed: "Facebook sign-in could not be completed. Please try again or use another sign-in method.",
      existing: "An account already exists for this email. Please sign in using your existing method.",
    };
    setStatus(messages[facebookError] || messages.failed, "error");
  }

  facebookSignInButton?.addEventListener("click", () => {
    if (!isServerPage) {
      setStatus("Open the local website to continue with Facebook.", "error");
      return;
    }
    window.location.assign(`/api/auth/facebook/start?returnUrl=${encodeURIComponent(returnUrl())}`);
  });

  const setBusy = (form, isBusy) => {
    form.querySelectorAll("button[type=submit]").forEach((button) => {
      button.disabled = isBusy;
      button.setAttribute("aria-busy", String(isBusy));
    });
  };

  const showIdentifierStep = () => {
    createForm.hidden = true;
    passwordResetForm.hidden = true;
    signInForm.hidden = false;
    identifierStep.hidden = false;
    passwordStep.hidden = true;
    password.disabled = true;
    password.value = "";
    setStatus("");
    identifier.focus();
  };

  const showPasswordStep = () => {
    const accountIdentifier = identifier.value.trim();
    if (!accountIdentifier) return;

    passwordResetForm.hidden = true;
    identifierDisplay.textContent = accountIdentifier;
    identifierStep.hidden = true;
    passwordStep.hidden = false;
    password.disabled = false;
    setStatus("");
    password.focus();
  };

  const showPasswordReset = () => {
    signInForm.hidden = true;
    createForm.hidden = true;
    passwordResetForm.hidden = false;
    resetRequestStep.hidden = false;
    resetConfirmStep.hidden = true;
    resetOtp.disabled = true;
    resetNewPassword.disabled = true;
    resetConfirmPassword.disabled = true;
    resetOtp.value = "";
    resetNewPassword.value = "";
    resetConfirmPassword.value = "";

    const accountIdentifier = identifier.value.trim();
    resetEmail.value = accountIdentifier;

    setStatus("");
    resetEmail.focus();
  };

  const showResetConfirmation = (email) => {
    resetEmail.value = email;
    resetEmailDisplay.textContent = email;
    resetRequestStep.hidden = true;
    resetConfirmStep.hidden = false;
    resetOtp.disabled = false;
    resetNewPassword.disabled = false;
    resetConfirmPassword.disabled = false;
    resetOtp.value = "";
    resetNewPassword.value = "";
    resetConfirmPassword.value = "";
    resetOtp.focus();
  };

  const showResetRequest = () => {
    resetConfirmStep.hidden = true;
    resetRequestStep.hidden = false;
    resetOtp.disabled = true;
    resetNewPassword.disabled = true;
    resetConfirmPassword.disabled = true;
    resetOtp.value = "";
    resetNewPassword.value = "";
    resetConfirmPassword.value = "";
    setStatus("");
    resetEmail.focus();
  };

  const apiErrorMessage = (payload, fallback) => {
    if (payload?.message) return payload.message;

    const validationErrors = Object.values(payload?.errors || {})
      .flat()
      .filter(Boolean);

    return validationErrors[0] || fallback;
  };

  const getCsrfToken = async () => {
    if (csrfToken) return csrfToken;

    const response = await fetch("/api/auth/csrf", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok || !payload?.token) {
      throw new Error("We could not prepare a secure sign-in request. Please refresh the page and try again.");
    }

    csrfToken = payload.token;
    return csrfToken;
  };

  const postJson = async (url, body) => {
    if (!isServerPage) {
      throw new Error("Start the site with dotnet run and open its localhost address. Accounts cannot be created from a file:// page.");
    }

    const token = await getCsrfToken();
    const response = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-TOKEN": token,
      },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(apiErrorMessage(payload, "Something went wrong. Please try again."));
    }

    return payload;
  };

  const finishAuthentication = (message) => {
    setStatus(message);
    window.setTimeout(() => {
      window.location.assign(returnUrl());
    }, 250);
  };

  const requestResetCode = async () => {
    const email = resetEmail.value.trim();
    setBusy(passwordResetForm, true);
    resendResetCodeButton?.setAttribute("aria-busy", "true");
    resendResetCodeButton && (resendResetCodeButton.disabled = true);

    try {
      const payload = await postJson("/api/auth/password-reset/request", { email });
      showResetConfirmation(email);
      setStatus(payload?.message || "If an account exists for those details, we’ve sent a verification code.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "We could not send a verification code. Please try again.", "error");
    } finally {
      setBusy(passwordResetForm, false);
      resendResetCodeButton?.removeAttribute("aria-busy");
      resendResetCodeButton && (resendResetCodeButton.disabled = false);
    }
  };

  signInForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (passwordStep.hidden) {
      showPasswordStep();
      return;
    }

    setBusy(signInForm, true);

    try {
      await postJson("/api/auth/login", {
        identifier: identifier.value.trim(),
        password: password.value,
      });
      finishAuthentication("Signed in successfully. Taking you back...");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "We could not sign you in. Please try again.", "error");
    } finally {
      setBusy(signInForm, false);
    }
  });

  createAccountButton?.addEventListener("click", () => {
    signInForm.hidden = true;
    createForm.hidden = false;
    setStatus("");
    createName.focus();
  });

  backToSignInButton?.addEventListener("click", showIdentifierStep);
  changeIdentifierButton?.addEventListener("click", showIdentifierStep);

  forgotPasswordButton?.addEventListener("click", showPasswordReset);
  resetBackToSignInButton?.addEventListener("click", showIdentifierStep);
  changeResetEmailButton?.addEventListener("click", showResetRequest);

  passwordResetForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (resetConfirmStep.hidden) {
      await requestResetCode();
      return;
    }

    if (resetNewPassword.value !== resetConfirmPassword.value) {
      setStatus("Your new passwords do not match.", "error");
      resetConfirmPassword.focus();
      return;
    }

    setBusy(passwordResetForm, true);

    try {
      await postJson("/api/auth/password-reset/confirm", {
        email: resetEmail.value.trim(),
        otp: resetOtp.value.trim(),
        newPassword: resetNewPassword.value,
      });
      finishAuthentication("Your password has been reset. Taking you back...");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "We could not reset your password. Please try again.", "error");
    } finally {
      setBusy(passwordResetForm, false);
    }
  });

  resendResetCodeButton?.addEventListener("click", requestResetCode);

  createForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setBusy(createForm, true);

    try {
      await postJson("/api/auth/register", {
        name: createName.value.trim(),
        identifier: createIdentifier.value.trim(),
        password: createPassword.value,
      });
      finishAuthentication("Your account has been created. Taking you back...");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "We could not create your account. Please try again.", "error");
    } finally {
      setBusy(createForm, false);
    }
  });

  if (!isServerPage) {
    setStatus("Opening the local sign-in page so your account can be saved securely.");
    window.location.replace("http://localhost:5088/login.html");
  }
})();
