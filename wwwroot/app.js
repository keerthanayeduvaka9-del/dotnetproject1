(() => {
  const storageKey = "keves-cafe-cart";
  const isServerPage = window.location.protocol !== "file:";
  let csrfToken;

  const catalog = {
    "masala-dosa": { id: "masala-dosa", name: "Masala Dosa", price: 120 },
    "idli-plate": { id: "idli-plate", name: "Idli Plate", price: 80 },
    "telugu-full-meals": { id: "telugu-full-meals", name: "Telugu Full Meals", price: 180 },
    "gulab-jamun": { id: "gulab-jamun", name: "Gulab Jamun", price: 90 },
    "semiya-payasam": { id: "semiya-payasam", name: "Semiya Payasam", price: 95 },
    "bellam-paramannam": { id: "bellam-paramannam", name: "Bellam Paramannam", price: 110 },
    "paneer-garden-pizza": { id: "paneer-garden-pizza", name: "Paneer Garden Pizza", price: 249 },
    "classic-veg-burger": { id: "classic-veg-burger", name: "Classic Veg Burger", price: 159 },
    "mango-mint-cooler": { id: "mango-mint-cooler", name: "Mango Mint Cooler", price: 130 },
    "watermelon-basil-splash": { id: "watermelon-basil-splash", name: "Watermelon Basil Splash", price: 140 },
    "lemon-ginger-fizz": { id: "lemon-ginger-fizz", name: "Lemon Ginger Fizz", price: 125 }
  };

  const quantityFrom = (value) => {
    const quantity = Number(value);
    return Number.isInteger(quantity) && quantity > 0 ? Math.min(quantity, 99) : 0;
  };

  const readCart = () => {
    try {
      const savedCart = JSON.parse(localStorage.getItem(storageKey) || "{}");
      if (!savedCart || typeof savedCart !== "object") return {};

      return Object.fromEntries(
        Object.entries(savedCart)
          .map(([productId, savedItem]) => {
            const quantity = quantityFrom(
              savedItem && typeof savedItem === "object" ? savedItem.quantity : savedItem
            );
            return [productId, quantity];
          })
          .filter(([productId, quantity]) => catalog[productId] && quantity > 0)
      );
    } catch {
      return {};
    }
  };

  let cart = readCart();

  const saveCart = () => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(cart));
    } catch {
      // The cart still works for this visit if browser storage is unavailable.
    }
  };

  const cartItems = () => Object.entries(cart)
    .filter(([productId, quantity]) => catalog[productId] && quantity > 0)
    .map(([productId, quantity]) => ({ ...catalog[productId], quantity }));

  const itemCount = () => cartItems().reduce((total, item) => total + item.quantity, 0);
  const cartTotal = () => cartItems().reduce((total, item) => total + item.price * item.quantity, 0);
  const money = (amount) => `Rs. ${Number(amount).toLocaleString("en-IN")}`;
  const itemLabel = (quantity) => `${quantity} item${quantity === 1 ? "" : "s"}`;

  const makeQuantityButton = (productId, change, label) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quantity-button";
    button.dataset.quantityChange = String(change);
    button.dataset.productId = productId;
    button.setAttribute("aria-label", label);
    button.textContent = change > 0 ? "+" : "-";
    return button;
  };

  const makeQuantityInput = (product) => {
    const input = document.createElement("input");
    input.className = "quantity-input";
    input.type = "number";
    input.min = "1";
    input.max = "99";
    input.step = "1";
    input.inputMode = "numeric";
    input.value = String(cart[product.id] || 1);
    input.dataset.quantityInput = "";
    input.dataset.productId = product.id;
    input.setAttribute("aria-label", `Quantity for ${product.name}`);
    return input;
  };

  const makeAddButton = (product) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "add-item";
    button.dataset.productId = product.id;
    button.setAttribute("aria-label", `Add ${product.name} to your cart`);
    button.append("Add to cart ");

    const icon = document.createElement("span");
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "+";
    button.append(icon);
    return button;
  };

  const makeQuantityControl = (product) => {
    const control = document.createElement("div");
    control.className = "add-item quantity-control";
    control.dataset.productId = product.id;
    control.setAttribute("aria-label", `Quantity for ${product.name}`);

    const label = document.createElement("span");
    label.className = "quantity-label";
    label.textContent = "Quantity";

    const actions = document.createElement("span");
    actions.className = "quantity-actions";
    actions.append(makeQuantityButton(product.id, -1, `Remove one ${product.name}`));
    actions.append(makeQuantityInput(product));
    actions.append(makeQuantityButton(product.id, 1, `Add one ${product.name}`));
    control.append(label, actions);
    return control;
  };

  const initialiseMenuCards = () => {
    document.querySelectorAll(".food-card").forEach((card) => {
      const productId = card.dataset.productId || card.querySelector("[data-product-id]")?.dataset.productId;
      if (productId && catalog[productId]) card.dataset.productId = productId;
    });
  };

  const renderMenuControls = () => {
    document.querySelectorAll(".food-card[data-product-id]").forEach((card) => {
      const product = catalog[card.dataset.productId];
      if (!product) return;

      const currentControl = card.querySelector(".quantity-control");
      const addButton = card.querySelector("button.add-item[data-product-id]");
      const quantity = cart[product.id] || 0;

      if (quantity > 0) {
        if (currentControl) {
          const input = currentControl.querySelector(".quantity-input");
          if (input) input.value = String(quantity);
        } else if (addButton) {
          addButton.replaceWith(makeQuantityControl(product));
        }
      } else if (currentControl) {
        currentControl.replaceWith(makeAddButton(product));
      }
    });
  };

  const renderHeaderCart = () => {
    const count = itemCount();
    const total = cartTotal();

    document.querySelectorAll("#order-count, [data-order-count]").forEach((element) => {
      element.textContent = itemLabel(count);
    });
    document.querySelectorAll("#order-total, [data-order-total]").forEach((element) => {
      element.textContent = money(total);
    });
    document.querySelectorAll(".order-bar").forEach((element) => {
      element.setAttribute("aria-label", `Your order: ${itemLabel(count)}, total ${money(total)}`);
    });
  };

  const makeCheckoutControl = (item) => {
    const controls = document.createElement("span");
    controls.className = "checkout-quantity-controls";
    controls.append(makeQuantityButton(item.id, -1, `Remove one ${item.name}`));

    const input = makeQuantityInput(item);
    input.className = "checkout-quantity-input";
    controls.append(input);
    controls.append(makeQuantityButton(item.id, 1, `Add one ${item.name}`));
    return controls;
  };

  const renderCheckout = () => {
    const checkoutItems = document.querySelector("#checkout-items");
    const checkoutTotal = document.querySelector("#checkout-total");
    if (!checkoutItems || !checkoutTotal) return;

    checkoutItems.replaceChildren();
    const items = cartItems();

    if (!items.length) {
      const emptyItem = document.createElement("li");
      emptyItem.textContent = "Your cart is empty. Add a dish from the menu.";
      checkoutItems.append(emptyItem);
    } else {
      items.forEach((item) => {
        const row = document.createElement("li");
        row.className = "checkout-item";

        const description = document.createElement("span");
        const name = document.createElement("strong");
        name.textContent = item.name;
        const price = document.createElement("small");
        price.textContent = `${money(item.price)} each`;
        description.append(name, price);

        const purchase = document.createElement("span");
        purchase.className = "checkout-item-purchase";
        purchase.append(makeCheckoutControl(item));
        const total = document.createElement("strong");
        total.textContent = money(item.price * item.quantity);
        purchase.append(total);

        row.append(description, purchase);
        checkoutItems.append(row);
      });
    }

    checkoutTotal.textContent = money(cartTotal());
  };

  const render = () => {
    renderMenuControls();
    renderHeaderCart();
    renderCheckout();
  };

  const setQuantity = (productId, quantity) => {
    if (!catalog[productId]) return;

    const safeQuantity = Number.isFinite(quantity) ? Math.min(99, Math.floor(quantity)) : 0;
    if (safeQuantity <= 0) delete cart[productId];
    else cart[productId] = safeQuantity;

    saveCart();
    render();
  };

  const addProduct = (productId) => {
    if (!catalog[productId]) return;
    setQuantity(productId, (cart[productId] || 0) + 1);
  };

  const enableSearch = () => {
    const form = document.querySelector(".menu-search");
    const input = document.querySelector("#dish-search");
    const status = document.querySelector("#search-status");
    const emptyMessage = document.querySelector(".no-search-results");
    if (!form || !input || !status || !emptyMessage) return;

    const filterMenu = () => {
      const query = input.value.trim().toLowerCase();
      const cards = [...document.querySelectorAll(".food-card")];
      let matches = 0;

      cards.forEach((card) => {
        const matchesQuery = !query || card.textContent.toLowerCase().includes(query);
        card.hidden = !matchesQuery;
        if (matchesQuery) matches += 1;
      });

      emptyMessage.hidden = matches > 0;
      status.textContent = query
        ? `${matches} dish${matches === 1 ? "" : "es"} found`
        : "Showing all dishes";
    };

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      filterMenu();
    });
    input.addEventListener("input", filterMenu);
  };

  const getCsrfToken = async () => {
    if (csrfToken) return csrfToken;

    const response = await fetch("/api/auth/csrf", {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.token) {
      throw new Error("Unable to prepare a secure order request. Please refresh and try again.");
    }

    csrfToken = payload.token;
    return csrfToken;
  };

  const apiError = (payload, fallback) => {
    if (payload?.message) return payload.message;
    const validationMessage = Object.values(payload?.errors || {}).flat().find(Boolean);
    return validationMessage || fallback;
  };

  const signInUrl = () => {
    const returnUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    return `/login.html?returnUrl=${encodeURIComponent(returnUrl)}`;
  };

  const orderDate = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.valueOf())) return "Order date unavailable";
    return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(date);
  };

  const renderOrderHistory = (orders) => {
    const history = document.querySelector("#order-history");
    if (!history) return;

    history.replaceChildren();
    if (!orders.length) {
      const empty = document.createElement("p");
      empty.className = "order-history-empty";
      empty.textContent = "You have not placed an order yet. Your completed orders will appear here.";
      history.append(empty);
      return;
    }

    orders.forEach((order) => {
      const card = document.createElement("article");
      card.className = "saved-order";

      const header = document.createElement("div");
      header.className = "saved-order-header";
      const title = document.createElement("div");
      title.className = "saved-order-title";
      const heading = document.createElement("strong");
      heading.textContent = `Order #${order.id}`;
      const date = document.createElement("span");
      date.textContent = orderDate(order.createdUtc);
      title.append(heading, date);
      const status = document.createElement("span");
      status.className = "order-status";
      status.textContent = order.status || "Placed";
      header.append(title, status);

      const items = document.createElement("ul");
      items.className = "saved-order-items";
      (order.items || []).forEach((item) => {
        const row = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = `${item.productName} × ${item.quantity}`;
        const lineTotal = document.createElement("strong");
        lineTotal.textContent = money(item.lineTotal);
        row.append(name, lineTotal);
        items.append(row);
      });

      const total = document.createElement("p");
      total.className = "saved-order-total";
      const label = document.createElement("span");
      label.textContent = "Order total";
      const amount = document.createElement("strong");
      amount.textContent = money(order.total);
      total.append(label, amount);
      card.append(header, items, total);
      history.append(card);
    });
  };

  const showOrderHistoryError = (message) => {
    const history = document.querySelector("#order-history");
    if (!history) return;
    history.replaceChildren();
    const error = document.createElement("p");
    error.className = "order-history-empty";
    error.textContent = message;
    history.append(error);
  };

  const loadOrderHistory = async () => {
    if (!document.querySelector("#order-history")) return;
    if (!isServerPage) {
      showOrderHistoryError("Open the localhost website to view saved orders.");
      return;
    }

    try {
      const response = await fetch("/api/orders", {
        credentials: "same-origin",
        headers: { Accept: "application/json" }
      });
      if (response.status === 401) {
        window.location.replace(signInUrl());
        return;
      }
      const payload = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(payload)) {
        throw new Error(apiError(payload, "Unable to load your saved orders."));
      }
      renderOrderHistory(payload);
    } catch (error) {
      showOrderHistoryError(error instanceof Error ? error.message : "Unable to load your saved orders.");
    }
  };

  const enableOrderSubmission = () => {
    const form = document.querySelector("#order-form");
    const message = document.querySelector("#form-message");
    if (!form || !message) return;

    const setMessage = (text, isError = false) => {
      message.textContent = text;
      message.classList.toggle("is-error", isError);
      message.classList.toggle("is-success", !isError && Boolean(text));
    };

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      setMessage("");

      if (!isServerPage) {
        setMessage("Open the localhost website to place an order and save it to MySQL.", true);
        return;
      }
      if (!cartItems().length) {
        setMessage("Add at least one item to your cart before placing an order.", true);
        return;
      }
      if (!form.checkValidity()) {
        form.reportValidity();
        return;
      }

      const button = form.querySelector(".place-order");
      button.disabled = true;
      button.textContent = "Placing order...";

      try {
        const token = await getCsrfToken();
        const response = await fetch("/api/orders", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-CSRF-TOKEN": token
          },
          body: JSON.stringify({
            customerName: document.querySelector("#customer-name").value.trim(),
            phone: document.querySelector("#customer-phone").value.trim(),
            deliveryAddress: document.querySelector("#customer-address").value.trim(),
            pincode: document.querySelector("#customer-pincode").value.trim(),
            deliveryType: document.querySelector("input[name='delivery-type']:checked")?.value || "",
            specialInstructions: document.querySelector("#special-instructions").value.trim(),
            items: cartItems().map((item) => ({ productId: item.id, quantity: item.quantity }))
          })
        });
        const payload = await response.json().catch(() => null);
        if (response.status === 401) {
          window.location.replace(signInUrl());
          return;
        }
        if (!response.ok) throw new Error(apiError(payload, "Unable to place your order. Please try again."));

        cart = {};
        saveCart();
        render();
        form.reset();
        setMessage(`Order #${payload.id} has been placed and saved to your account.`);
        await loadOrderHistory();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Unable to place your order. Please try again.", true);
      } finally {
        button.disabled = false;
        button.textContent = "Place order →";
      }
    });
  };

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;

    const addButton = event.target.closest("button.add-item[data-product-id]");
    if (addButton) {
      addProduct(addButton.dataset.productId);
      return;
    }

    const quantityButton = event.target.closest("[data-quantity-change]");
    if (!quantityButton) return;

    const productId = quantityButton.dataset.productId;
    const change = Number(quantityButton.dataset.quantityChange);
    if (!productId || !Number.isFinite(change)) return;
    setQuantity(productId, (cart[productId] || 0) + change);
  });

  document.addEventListener("change", (event) => {
    if (!(event.target instanceof Element)) return;
    const quantityInput = event.target.closest("[data-quantity-input]");
    if (!quantityInput) return;
    setQuantity(quantityInput.dataset.productId, Number(quantityInput.value));
  });

  initialiseMenuCards();
  enableSearch();
  enableOrderSubmission();
  render();
  loadOrderHistory();
})();
