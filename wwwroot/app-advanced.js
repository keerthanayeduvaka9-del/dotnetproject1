(() => {
  const storageKey = "keekos-restaurant-cart";
  const legacyStorageKey = "keves-cafe-cart";
  const isServerPage = window.location.protocol !== "file:";
  const supportPhone = "+918555859771";
  let csrfToken;
  let restaurantStatus;
  let firstOrderEligible = null;
  let favouriteProductIds = new Set();
  let latestOrders = new Map();
  let savedAddresses = [];
  let selectedAddressId = null;
  let addressSelectionTouched = false;
  let addressInteractionVersion = 0;
  let contactFieldsEdited = false;
  let selectedAddressHasContact = false;
  let initialAddressesLoaded = false;
  let addressLoadSequence = 0;

  const catalog = {
    "masala-dosa": { id: "masala-dosa", name: "Masala Dosa", price: 120, image: "dosa.jpeg" },
    "podi-dosa": { id: "podi-dosa", name: "Podi Dosa", price: 130, image: "podi-dosa.jpg" },
    "idli-plate": { id: "idli-plate", name: "Idli Plate", price: 80, image: "idli.jpg" },
    "telugu-full-meals": { id: "telugu-full-meals", name: "Telugu Full Meals", price: 180, image: "telugu-meals-new.jpg" },
    "gulab-jamun": { id: "gulab-jamun", name: "Gulab Jamun", price: 90, image: "gulab-jamun.jpg" },
    "semiya-payasam": { id: "semiya-payasam", name: "Semiya Payasam", price: 95, image: "semiya.jpeg" },
    "bellam-paramannam": { id: "bellam-paramannam", name: "Bellam Paramannam", price: 110, image: "paramannam.jpg" },
    "paneer-garden-pizza": { id: "paneer-garden-pizza", name: "Paneer Garden Pizza", price: 249, image: "paneer-pizza-new.jpg" },
    "tandoori-paneer-pizza": { id: "tandoori-paneer-pizza", name: "Tandoori Paneer Pizza", price: 269, image: "paneer-pizza.png" },
    "classic-veg-burger": { id: "classic-veg-burger", name: "Classic Veg Burger", price: 159, image: "veg-burger-new.jpg" },
    "spicy-veg-burger": { id: "spicy-veg-burger", name: "Spicy Veg Burger", price: 169, image: "veg-burger.png" },
    "mango-mint-cooler": { id: "mango-mint-cooler", name: "Mango Mint Cooler", price: 130, image: "mango-mint-mocktail.png" },
    "watermelon-basil-splash": { id: "watermelon-basil-splash", name: "Watermelon Basil Splash", price: 140, image: "watermelon-basil-mocktail.png" },
    "lemon-ginger-fizz": { id: "lemon-ginger-fizz", name: "Lemon Ginger Fizz", price: 125, image: "lemon-ginger-fizz-mocktail.png" }
  };

  const addOnPrices = { None: 0, "Extra chutney": 15, "Extra rice": 20, "Extra cheese": 30 };
  const portionPrices = { Regular: 0, Large: 45 };
  const spiceLevels = ["Mild", "Medium", "Hot"];
  const defaultCustomization = () => ({ spiceLevel: "Medium", noOnionGarlic: false, addOn: "None", portionSize: "Regular", note: "" });

  const normalizeCustomization = (value) => {
    const base = defaultCustomization();
    if (!value || typeof value !== "object") return base;
    return {
      spiceLevel: spiceLevels.includes(value.spiceLevel) ? value.spiceLevel : base.spiceLevel,
      noOnionGarlic: Boolean(value.noOnionGarlic),
      addOn: Object.hasOwn(addOnPrices, value.addOn) ? value.addOn : base.addOn,
      portionSize: Object.hasOwn(portionPrices, value.portionSize) ? value.portionSize : base.portionSize,
      note: typeof value.note === "string" ? value.note.slice(0, 180) : ""
    };
  };

  const quantityFrom = (value) => {
    const quantity = Number(value);
    return Number.isInteger(quantity) && quantity > 0 ? Math.min(quantity, 99) : 0;
  };

  const readCart = () => {
    try {
      const raw = localStorage.getItem(storageKey) || localStorage.getItem(legacyStorageKey) || "{}";
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return {};
      return Object.fromEntries(Object.entries(saved)
        .map(([productId, savedItem]) => {
          const quantity = quantityFrom(savedItem && typeof savedItem === "object" ? savedItem.quantity : savedItem);
          const customization = normalizeCustomization(savedItem && typeof savedItem === "object" ? savedItem.customization : null);
          return [productId, { quantity, customization }];
        })
        .filter(([productId, entry]) => catalog[productId] && entry.quantity > 0));
    } catch {
      return {};
    }
  };

  let cart = readCart();
  const saveCart = () => {
    try { localStorage.setItem(storageKey, JSON.stringify(cart)); } catch { /* The cart still works for this visit. */ }
  };

  // A file:// page cannot call the order API. Carry only cart selections, never
  // checkout details or free-text dish notes, to the local application.
  const transferPrefix = "#cart-transfer=";
  if (!isServerPage && document.querySelector("#order-form")) {
    const transfer = Object.fromEntries(Object.entries(cart).map(([id, entry]) => {
      const { note, ...choices } = entry.customization;
      return [id, { quantity: entry.quantity, customization: choices }];
    }));
    const fragment = Object.keys(transfer).length ? transferPrefix + encodeURIComponent(JSON.stringify(transfer)) : "";
    window.location.replace(`http://localhost:5088/order.html${fragment}`);
    return;
  }
  if (isServerPage && window.location.pathname.toLowerCase() === "/order.html" && window.location.hash.startsWith(transferPrefix)) {
    try {
      const encoded = window.location.hash.slice(transferPrefix.length);
      if (encoded.length > 12000) throw new Error("Cart transfer too large");
      const incoming = JSON.parse(decodeURIComponent(encoded));
      if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) throw new Error("Invalid cart transfer");
      const validItems = Object.fromEntries(Object.entries(incoming)
        .filter(([id, entry]) => Object.hasOwn(catalog, id) && entry && typeof entry === "object" && quantityFrom(entry.quantity))
        .map(([id, entry]) => [id, { quantity: quantityFrom(entry.quantity), customization: normalizeCustomization({ ...entry.customization, note: "" }) }]));
      if (Object.keys(validItems).length) {
        // Keep a recoverable copy before a transferred item replaces a same-ID item.
        if (Object.keys(cart).some((id) => Object.hasOwn(validItems, id))) {
          try { localStorage.setItem(`${storageKey}-before-transfer`, JSON.stringify(cart)); } catch { /* Continue with the selected cart. */ }
        }
        cart = { ...cart, ...validItems };
        saveCart();
      }
    } catch { /* Ignore malformed or unavailable transfer data. */ }
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  const cartEntry = (productId) => cart[productId] || { quantity: 0, customization: defaultCustomization() };
  const cartQuantity = (productId) => cartEntry(productId).quantity;
  const customizationSurcharge = (customization) => (addOnPrices[customization.addOn] || 0) + (portionPrices[customization.portionSize] || 0);
  const cartItems = () => Object.entries(cart)
    .filter(([productId, entry]) => catalog[productId] && entry.quantity > 0)
    .map(([productId, entry]) => {
      const customization = normalizeCustomization(entry.customization);
      return { ...catalog[productId], quantity: entry.quantity, customization, unitPrice: catalog[productId].price + customizationSurcharge(customization) };
    });
  const itemCount = () => cartItems().reduce((total, item) => total + item.quantity, 0);
  const cartSubtotal = () => cartItems().reduce((total, item) => total + item.unitPrice * item.quantity, 0);
  const money = (amount) => `Rs. ${Number(amount || 0).toLocaleString("en-IN")}`;
  const itemLabel = (quantity) => `${quantity} item${quantity === 1 ? "" : "s"}`;
  const getCheckedValue = (name, fallback = "") => document.querySelector(`input[name='${name}']:checked`)?.value || fallback;

  const getCheckoutTotals = () => {
    const subtotal = cartSubtotal();
    const fulfilmentType = getCheckedValue("fulfilment-type", "Delivery");
    const freeDeliveryThreshold = Number(restaurantStatus?.freeDeliveryThreshold ?? 500);
    const standardDeliveryFee = Number(restaurantStatus?.standardDeliveryFee ?? 50);
    const deliveryFee = subtotal > 0 && fulfilmentType === "Delivery" && subtotal <= freeDeliveryThreshold ? standardDeliveryFee : 0;
    const couponCode = document.querySelector("#coupon-code")?.value.trim().toUpperCase() || "";
    let discount = 0;
    let couponHint = "Choose one offer below or enter a code.";
    if (couponCode === "WELCOME10") {
      discount = firstOrderEligible === true ? Math.min(75, Math.round(subtotal * 10) / 100) : 0;
      couponHint = firstOrderEligible === true ? "Your first-order discount is included." : firstOrderEligible === false ? "WELCOME10 is for your first order only." : "First-order eligibility will be confirmed when you place your order.";
    } else if (couponCode === "SAVE20") {
      discount = subtotal >= 299 ? 20 : 0;
      couponHint = discount ? "Your Rs. 20 discount is included." : "SAVE20 needs a food subtotal of at least Rs. 299.";
    } else if (couponCode === "KEEKOS50" || couponCode === "FRIEND50") {
      discount = subtotal >= 499 ? 50 : 0;
      couponHint = discount ? "Your Rs. 50 offer is included." : "This offer needs a food subtotal of Rs. 499.";
    } else if (couponCode) {
      couponHint = "Use WELCOME10, SAVE20, KEEKOS50, or FRIEND50.";
    }
    return { subtotal, fulfilmentType, deliveryFee, discount, total: Math.max(0, subtotal + deliveryFee - discount), couponHint };
  };

  const createButton = (label, className = "") => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    return button;
  };
  const makeQuantityButton = (productId, change, label) => {
    const button = createButton(change > 0 ? "+" : "-", "quantity-button");
    button.dataset.quantityChange = String(change);
    button.dataset.productId = productId;
    button.setAttribute("aria-label", label);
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
    input.value = String(cartQuantity(product.id) || 1);
    input.dataset.quantityInput = "";
    input.dataset.productId = product.id;
    input.setAttribute("aria-label", `Quantity for ${product.name}`);
    return input;
  };
  const makeAddButton = (product) => {
    const button = createButton("", "add-item");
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
  const createFavouriteButton = (productId) => {
    const active = favouriteProductIds.has(productId);
    const button = createButton(active ? "Saved" : "Save favourite", "favourite-toggle");
    button.dataset.favouriteProductId = productId;
    button.classList.toggle("is-favourite", active);
    button.setAttribute("aria-pressed", String(active));
    button.setAttribute("aria-label", active ? "Remove from favourites" : "Save as favourite");
    return button;
  };

  const initialiseMenuCards = () => {
    document.querySelectorAll(".food-card").forEach((card) => {
      const productId = card.dataset.productId || card.querySelector("[data-product-id]")?.dataset.productId;
      if (!productId || !catalog[productId]) return;
      card.dataset.productId = productId;
      const content = card.querySelector(".card-content");
      if (content && !content.querySelector(".favourite-toggle")) content.append(createFavouriteButton(productId));
    });
  };
  const renderMenuControls = () => {
    document.querySelectorAll(".food-card[data-product-id]").forEach((card) => {
      const product = catalog[card.dataset.productId];
      if (!product) return;
      const currentControl = card.querySelector(".quantity-control");
      const addButton = card.querySelector("button.add-item[data-product-id]");
      const quantity = cartQuantity(product.id);
      if (quantity > 0) {
        if (currentControl) {
          const input = currentControl.querySelector(".quantity-input");
          if (input) input.value = String(quantity);
        } else if (addButton) addButton.replaceWith(makeQuantityControl(product));
      } else if (currentControl) currentControl.replaceWith(makeAddButton(product));
      const favouriteButton = card.querySelector(".favourite-toggle");
      if (favouriteButton) favouriteButton.replaceWith(createFavouriteButton(product.id));
    });
  };
  const renderHeaderCart = () => {
    const count = itemCount();
    const subtotal = cartSubtotal();
    document.querySelectorAll("#order-count, [data-order-count]").forEach((element) => { element.textContent = itemLabel(count); });
    document.querySelectorAll("#order-total, [data-order-total]").forEach((element) => { element.textContent = money(subtotal); });
    document.querySelectorAll(".order-bar").forEach((element) => { element.setAttribute("aria-label", `Your order: ${itemLabel(count)}, total ${money(subtotal)}`); });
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
  const createChoiceGroup = (productId, field, labelText, values, selected) => {
    const group = document.createElement("fieldset");
    group.className = "dish-choice-group";
    const legend = document.createElement("legend");
    legend.textContent = labelText;
    const hint = document.createElement("p");
    hint.className = "dish-choice-hint";
    hint.textContent = "Choose one";
    group.append(legend, hint);
    values.forEach((value) => {
      const label = document.createElement("label");
      label.className = "dish-choice-option";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = `dish-${productId}-${field}`;
      input.value = value;
      input.checked = value === selected;
      input.dataset.customizationField = field;
      input.dataset.productId = productId;
      const name = document.createElement("span");
      name.textContent = value;
      const price = document.createElement("small");
      const surcharge = field === "addOn" ? addOnPrices[value] : field === "portionSize" ? portionPrices[value] : 0;
      price.textContent = surcharge ? `+ ${money(surcharge)}` : "Included";
      label.append(input, name, price);
      group.append(label);
    });
    return group;
  };
  const renderDishCustomizations = () => {
    const container = document.querySelector("#dish-customizations");
    if (!container) return;
    const existingPanels = [...container.querySelectorAll(".dish-customization")];
    const openItems = new Set(existingPanels.filter((panel) => panel.open).map((panel) => panel.dataset.productId));
    const active = document.activeElement;
    const activeControl = active instanceof HTMLElement && container.contains(active) && active.dataset.customizationField
      ? { productId: active.dataset.productId, field: active.dataset.customizationField, value: active.value }
      : null;
    container.replaceChildren();
    const items = cartItems();
    if (!items.length) {
      const message = document.createElement("p");
      message.className = "dish-customizations-empty";
      message.textContent = "Add dishes to choose spice level, add-ons, portion size, and individual notes.";
      container.append(message);
      return;
    }
    items.forEach((item) => {
      const panel = document.createElement("details");
      panel.className = "dish-customization";
      panel.dataset.productId = item.id;
      panel.open = openItems.has(item.id);
      const title = document.createElement("summary");
      title.className = "dish-customization-title";
      const titleCopy = document.createElement("span");
      titleCopy.className = "dish-customization-copy";
      const heading = document.createElement("strong");
      heading.textContent = item.name;
      const summary = document.createElement("small");
      summary.textContent = `${item.quantity} x ${money(item.unitPrice)} each`;
      const selection = document.createElement("span");
      selection.className = "dish-customization-selection";
      selection.textContent = customizationSummary(item.customization);
      titleCopy.append(heading, summary, selection);
      const edit = document.createElement("span");
      edit.className = "dish-customization-edit";
      edit.textContent = "Customise";
      title.append(titleCopy, edit);
      const choices = document.createElement("div");
      choices.className = "dish-choices";
      choices.append(createChoiceGroup(item.id, "spiceLevel", "Spice level", spiceLevels, item.customization.spiceLevel), createChoiceGroup(item.id, "portionSize", "Portion size", Object.keys(portionPrices), item.customization.portionSize), createChoiceGroup(item.id, "addOn", "Add an extra", Object.keys(addOnPrices), item.customization.addOn));
      const noOnionLabel = document.createElement("label");
      noOnionLabel.className = "dish-checkbox";
      const noOnionInput = document.createElement("input");
      noOnionInput.type = "checkbox";
      noOnionInput.checked = item.customization.noOnionGarlic;
      noOnionInput.dataset.customizationField = "noOnionGarlic";
      noOnionInput.dataset.productId = item.id;
      noOnionLabel.append(noOnionInput, " No onion / garlic");
      const noteLabel = document.createElement("label");
      noteLabel.className = "dish-note";
      const noteCaption = document.createElement("span");
      noteCaption.textContent = "Special request (optional)";
      const note = document.createElement("input");
      note.type = "text";
      note.maxLength = 180;
      note.placeholder = "Example: Make it extra crispy";
      note.value = item.customization.note;
      note.dataset.customizationField = "note";
      note.dataset.productId = item.id;
      noteLabel.append(noteCaption, note);
      const body = document.createElement("div");
      body.className = "dish-customization-body";
      const done = document.createElement("button");
      done.type = "button";
      done.className = "dish-customization-done";
      done.textContent = "Done";
      body.append(choices, noOnionLabel, noteLabel, done);
      panel.append(title, body);
      container.append(panel);
    });
    if (activeControl) {
      const replacement = [...container.querySelectorAll("[data-customization-field]")].find((control) =>
        control.dataset.productId === activeControl.productId && control.dataset.customizationField === activeControl.field &&
        (control.type !== "radio" || control.value === activeControl.value));
      replacement?.focus();
    }
  };
  const renderCheckoutTotals = () => {
    const totals = getCheckoutTotals();
    const update = (selector, value) => document.querySelectorAll(selector).forEach((element) => { element.textContent = value; });
    update("#checkout-subtotal", money(totals.subtotal));
    update("#checkout-delivery-fee", !totals.subtotal ? "—" : totals.deliveryFee ? money(totals.deliveryFee) : "FREE");
    update("#checkout-discount", totals.discount ? `- ${money(totals.discount)}` : money(0));
    update("#checkout-total", money(totals.total));
    const placeOrderButton = document.querySelector('.place-order[form="order-form"]');
    if (placeOrderButton && !placeOrderButton.disabled) placeOrderButton.textContent = totals.subtotal ? `Place order (${money(totals.total)})` : "Place order";
    const couponHint = document.querySelector("#coupon-hint");
    if (couponHint) couponHint.textContent = totals.couponHint;
    const deliveryMinimum = document.querySelector("#delivery-minimum");
    if (deliveryMinimum) {
      const threshold = Number(restaurantStatus?.freeDeliveryThreshold ?? 500);
      deliveryMinimum.textContent = totals.fulfilmentType === "Pickup" ? "Pickup is free." : totals.subtotal > threshold ? "You've unlocked free delivery!" : `Delivery is Rs. 50. Free on food orders above ${money(threshold)}.`;
    }
  };
  const renderCheckout = () => {
    const checkoutItems = document.querySelector("#checkout-items");
    const checkoutTotal = document.querySelector("#checkout-total");
    if (checkoutItems && checkoutTotal) {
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
          const image = document.createElement("img");
          image.className = "checkout-item-image";
          image.src = item.image;
          image.alt = "";
          const description = document.createElement("span");
          description.className = "checkout-item-description";
          const name = document.createElement("strong");
          name.textContent = item.name;
          const detail = document.createElement("small");
          const options = [item.customization.spiceLevel, item.customization.portionSize];
          if (item.customization.addOn !== "None") options.push(item.customization.addOn);
          detail.textContent = `${money(item.unitPrice)} each - ${options.join(", ")}`;
          description.append(name, detail);
          const purchase = document.createElement("span");
          purchase.className = "checkout-item-purchase";
          purchase.append(makeCheckoutControl(item));
          const total = document.createElement("strong");
          total.textContent = money(item.unitPrice * item.quantity);
          purchase.append(total);
          row.append(image, description, purchase);
          checkoutItems.append(row);
        });
      }
    }
    renderDishCustomizations();
    renderCheckoutTotals();
  };
  const render = () => { renderMenuControls(); renderHeaderCart(); renderCheckout(); };
  const setQuantity = (productId, quantity) => {
    if (!catalog[productId]) return;
    const safeQuantity = Number.isFinite(quantity) ? Math.min(99, Math.floor(quantity)) : 0;
    if (safeQuantity <= 0) delete cart[productId];
    else cart[productId] = { quantity: safeQuantity, customization: normalizeCustomization(cartEntry(productId).customization) };
    saveCart();
    render();
  };
  const addProduct = (productId) => { if (catalog[productId]) setQuantity(productId, cartQuantity(productId) + 1); };
  const customizationSummary = (customization) => {
    const options = [customization.spiceLevel, customization.portionSize];
    if (customization.addOn !== "None") options.push(customization.addOn);
    if (customization.noOnionGarlic) options.push("No onion / garlic");
    if (customization.note) options.push("Special request added");
    return options.join(" · ");
  };
  const updateCustomization = (productId, field, value) => {
    if (!catalog[productId] || !cart[productId]) return;
    const customization = normalizeCustomization(cart[productId].customization);
    customization[field] = field === "noOnionGarlic" ? Boolean(value) : value;
    cart[productId].customization = normalizeCustomization(customization);
    saveCart();
    if (field === "note") {
      const panel = [...document.querySelectorAll(".dish-customization")].find((item) => item.dataset.productId === productId);
      const selection = panel?.querySelector(".dish-customization-selection");
      if (selection) selection.textContent = customizationSummary(cart[productId].customization);
      return;
    }
    render();
  };

  const enableSearch = () => {
    const form = document.querySelector(".menu-search");
    const input = document.querySelector("#dish-search");
    const status = document.querySelector("#search-status");
    const emptyMessage = document.querySelector(".no-search-results");
    const priceFilterButtons = [...document.querySelectorAll("[data-price-filter]")];
    if (!form || !input || !status || !emptyMessage || !priceFilterButtons.length) return;
    let selectedPriceFilter = "all";

    const matchesPriceFilter = (price) => {
      switch (selectedPriceFilter) {
        case "under-100": return price < 100;
        case "100-150": return price >= 100 && price <= 150;
        case "over-150": return price > 150;
        default: return true;
      }
    };

    const filterDescription = () => ({
      "under-100": "under ₹100",
      "100-150": "between ₹100 and ₹150",
      "over-150": "over ₹150"
    }[selectedPriceFilter] || "");

    const filterMenu = () => {
      const query = input.value.trim().toLowerCase();
      const cards = [...document.querySelectorAll(".food-card")];
      let matches = 0;
      cards.forEach((card) => {
        const matchesQuery = !query || card.textContent.toLowerCase().includes(query);
        const price = catalog[card.dataset.productId]?.price;
        const matchesPrice = Number.isFinite(price) && matchesPriceFilter(price);
        const isMatch = matchesQuery && matchesPrice;
        card.hidden = !isMatch;
        if (isMatch) matches += 1;
      });

      document.querySelectorAll(".menu-subsection").forEach((section) => {
        section.hidden = ![...section.querySelectorAll(".food-card")].some((card) => !card.hidden);
      });

      emptyMessage.hidden = matches > 0;
      const description = filterDescription();
      status.textContent = query || description
        ? `${matches} dish${matches === 1 ? "" : "es"} found${description ? ` ${description}` : ""}`
        : "Showing all dishes";
    };
    form.addEventListener("submit", (event) => { event.preventDefault(); filterMenu(); });
    input.addEventListener("input", filterMenu);
    priceFilterButtons.forEach((button) => {
      button.addEventListener("click", () => {
        selectedPriceFilter = button.dataset.priceFilter || "all";
        priceFilterButtons.forEach((filterButton) => {
          const isSelected = filterButton === button;
          filterButton.classList.toggle("is-active", isSelected);
          filterButton.setAttribute("aria-pressed", String(isSelected));
        });
        filterMenu();
      });
    });
  };
  const getCsrfToken = async () => {
    if (csrfToken) return csrfToken;
    const response = await fetch("/api/auth/csrf", { credentials: "same-origin", headers: { Accept: "application/json" } });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.token) throw new Error("Unable to prepare a secure request. Please refresh and try again.");
    csrfToken = payload.token;
    return csrfToken;
  };
  const apiError = (payload, fallback) => payload?.message || Object.values(payload?.errors || {}).flat().find(Boolean) || fallback;
  const signInUrl = () => `/login.html?returnUrl=${encodeURIComponent(`${window.location.pathname}${window.location.search}${window.location.hash}`)}`;
  const orderDate = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? "Order date unavailable" : new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(date);
  };
  const etaDate = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? "ETA will be confirmed soon" : new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" }).format(date);
  };
  const localTracking = (order) => {
    const pickup = order.fulfilmentType === "Pickup";
    const labels = pickup ? ["Confirmed", "Preparing", "Ready for pickup", "Collected"] : ["Confirmed", "Preparing", "Out for delivery", "Delivered"];
    const status = (order.status || "Confirmed").toLowerCase();
    const current = status === "preparing" ? 1 : ["out for delivery", "on the way", "ready for pickup"].includes(status) ? 2 : ["delivered", "collected"].includes(status) ? 3 : 0;
    return { currentStatus: order.status || "Confirmed", estimatedArrivalUtc: order.estimatedArrivalUtc, steps: labels.map((label, index) => ({ label, state: index < current ? "complete" : index === current ? "current" : "upcoming" })) };
  };
  const renderTracker = (order) => {
    const tracking = order.tracking || localTracking(order);
    const tracker = document.createElement("section");
    tracker.className = "order-tracker";
    const heading = document.createElement("div");
    heading.className = "order-tracker-heading";
    const title = document.createElement("strong");
    title.textContent = "Order tracking";
    const orderNumber = document.createElement("span");
    orderNumber.className = "tracking-order-number";
    orderNumber.textContent = `Order #${order.id}`;
    const eta = document.createElement("span");
    const estimatedArrival = tracking.estimatedArrivalUtc || order.estimatedArrivalUtc;
    eta.className = "tracking-eta";
    eta.textContent = estimatedArrival
      ? `${order.fulfilmentType === "Pickup" ? "Estimated ready time" : "Estimated arrival"}: ${etaDate(estimatedArrival)}`
      : "Estimated time will be confirmed soon";
    heading.append(title, orderNumber, eta);
    const steps = document.createElement("ol");
    steps.className = "tracking-steps";
    const statusIndex = (status) => {
      switch (String(status || "").trim().toLowerCase()) {
        case "placed": case "confirmed": return 0;
        case "preparing": return 1;
        case "ready for pickup": case "out for delivery": case "on the way": return 2;
        case "collected": case "delivered": return 3;
        default: return -1;
      }
    };
    (tracking.steps || []).forEach((step, index) => {
      const item = document.createElement("li");
      item.className = `tracking-step is-${step.state || "upcoming"}`;
      if (step.state === "current") item.setAttribute("aria-current", "step");
      const mark = document.createElement("span");
      mark.className = "tracking-marker";
      mark.setAttribute("aria-hidden", "true");
      if (step.state === "complete") mark.textContent = "✓";
      const content = document.createElement("div");
      content.className = "tracking-step-content";
      const label = document.createElement("strong");
      label.textContent = step.label;
      const state = document.createElement("span");
      state.className = "tracking-step-state";
      state.textContent = step.state === "current" ? "Current" : step.state === "complete" ? "Completed" : "Upcoming";
      content.append(label, state);
      const update = (tracking.updates || []).find((entry) => statusIndex(entry.status) === index);
      if (update?.note) {
        const detail = document.createElement("span");
        detail.className = "tracking-step-detail";
        detail.textContent = update.note;
        content.append(detail);
      }
      if (update?.updatedUtc && !Number.isNaN(new Date(update.updatedUtc).valueOf())) {
        const time = document.createElement("time");
        time.className = "tracking-step-time";
        time.dateTime = update.updatedUtc;
        time.textContent = orderDate(update.updatedUtc);
        content.append(time);
      }
      item.append(mark, content);
      steps.append(item);
    });
    const note = document.createElement("p");
    note.className = "tracking-note";
    note.textContent = order.fulfilmentType === "Pickup"
      ? "Shows the latest recorded pickup status."
      : "Shows your order status, not the rider's live location.";
    tracker.append(heading);
    if (order.fulfilmentType !== "Pickup") {
      const rider = document.createElement("img");
      rider.className = "tracking-rider-illustration";
      rider.src = "tracking-rider.svg?v=keekos-bicycle-1";
      rider.alt = "Illustration of a Keekos delivery rider on a bicycle";
      tracker.append(rider);
    }
    tracker.append(steps, note);
    return tracker;
  };
  const renderReview = (order) => {
    const panel = document.createElement("section");
    panel.className = "order-review";
    const review = order.review;
    const title = document.createElement("strong");
    title.textContent = review?.rating ? "Your saved feedback" : "Rate your Keekos order";
    const help = document.createElement("span");
    help.textContent = "Choose a star rating and add an optional comment.";
    const form = document.createElement("form");
    form.className = "review-form";
    const stars = document.createElement("div");
    stars.className = "rating-stars";
    stars.setAttribute("role", "group");
    stars.setAttribute("aria-label", "Choose your rating");
    let selectedRating = Number(review?.rating) || 0;
    const starButtons = [];
    const updateStars = () => starButtons.forEach((button, index) => {
      const value = index + 1;
      button.textContent = value <= selectedRating ? "★" : "☆";
      button.setAttribute("aria-pressed", String(value === selectedRating));
    });
    for (let rating = 1; rating <= 5; rating += 1) {
      const button = createButton("☆", "rating-star");
      button.setAttribute("aria-label", `${rating} out of 5 stars`);
      button.addEventListener("click", () => { selectedRating = rating; updateStars(); });
      starButtons.push(button);
      stars.append(button);
    }
    updateStars();
    const commentLabel = document.createElement("label");
    commentLabel.textContent = "Comment (optional)";
    const comment = document.createElement("textarea");
    comment.maxLength = 300;
    comment.rows = 2;
    comment.placeholder = "Tell us about your meal";
    comment.value = review?.comment || "";
    commentLabel.append(comment);
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "review-submit";
    submit.textContent = review?.rating ? "Update feedback" : "Submit feedback";
    const message = document.createElement("p");
    message.className = "review-message";
    message.setAttribute("role", "status");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!selectedRating) { message.textContent = "Please choose a star rating."; return; }
      submit.disabled = true;
      message.textContent = "Saving your feedback…";
      try {
        await submitReview(order.id, selectedRating, comment.value);
        message.textContent = "Feedback saved.";
        submit.disabled = false;
      } catch (error) {
        message.textContent = error instanceof Error ? error.message : "Unable to save your feedback. Please try again.";
        submit.disabled = false;
      }
    });
    form.append(stars, commentLabel, submit, message);
    panel.append(title, help, form);
    return panel;
  };
  const renderOrderHistory = (orders) => {
    const history = document.querySelector("#order-history");
    if (!history) return;
    const existingCards = [...history.querySelectorAll(".saved-order")];
    const openOrderIds = new Set(existingCards.filter((card) => card.querySelector(".saved-order-tracking")?.open).map((card) => card.dataset.orderId));
    const openDetailsIds = new Set(existingCards.filter((card) => card.querySelector(".saved-order-details")?.open).map((card) => card.dataset.orderId));
    latestOrders = new Map(orders.map((order) => [String(order.id), order]));
    history.replaceChildren();
    if (!orders.length) {
      const empty = document.createElement("p");
      empty.className = "order-history-empty";
      empty.textContent = "You have not placed an order yet. Your completed orders and tracking will appear here.";
      history.append(empty);
      return;
    }
    orders.forEach((order) => {
      const card = document.createElement("article");
      card.className = "saved-order";
      card.dataset.orderId = String(order.id);
      const header = document.createElement("div");
      header.className = "saved-order-header";
      const identity = document.createElement("div");
      identity.className = "saved-order-identity";
      const image = document.createElement("img");
      image.className = "saved-order-image";
      image.src = catalog[order.items?.[0]?.productId]?.image || "cook-mascot.png";
      image.alt = "";
      const title = document.createElement("div");
      title.className = "saved-order-title";
      const heading = document.createElement("strong");
      heading.textContent = order.items?.[0]?.productName || "Keekos Restaurant";
      const date = document.createElement("span");
      date.textContent = `Order #${order.id} · ${orderDate(order.createdUtc)} · ${order.fulfilmentType || "Delivery"}`;
      title.append(heading, date);
      identity.append(image, title);
      const status = document.createElement("span");
      status.className = "order-status";
      status.textContent = order.status || "Confirmed";
      header.append(identity, status);
      const summary = document.createElement("div");
      summary.className = "saved-order-summary";
      const summaryHeading = document.createElement("strong");
      summaryHeading.className = "saved-order-summary-heading";
      summaryHeading.textContent = "Your order";
      const items = document.createElement("ul");
      items.className = "saved-order-items";
      (order.items || []).forEach((item) => {
        const row = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = `${item.productName} x ${item.quantity}`;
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
      summary.append(summaryHeading, items, total);
      const tracking = document.createElement("details");
      tracking.className = "saved-order-tracking";
      tracking.open = openOrderIds.has(String(order.id));
      const trackingToggle = document.createElement("summary");
      trackingToggle.textContent = "Track order";
      tracking.append(trackingToggle, renderTracker(order));
      const details = document.createElement("details");
      details.className = "saved-order-details";
      details.open = openDetailsIds.has(String(order.id));
      const detailsToggle = document.createElement("summary");
      detailsToggle.textContent = "Order details";
      const detailsContent = document.createElement("div");
      detailsContent.className = "saved-order-details-content";
      const addDetail = (labelText, valueText) => {
        const row = document.createElement("p");
        const label = document.createElement("span");
        const value = document.createElement("strong");
        label.textContent = labelText;
        value.textContent = valueText;
        row.append(label, value);
        detailsContent.append(row);
      };
      addDetail("Order number", `#${order.id}`);
      addDetail("Placed", orderDate(order.createdUtc));
      addDetail("Order type", order.fulfilmentType || "Delivery");
      if (order.customerName) addDetail("Customer", order.customerName);
      if (order.paymentMethod) addDetail("Payment method", order.paymentMethod);
      if (order.deliverySlot) addDetail("Delivery / pickup slot", order.deliverySlot);
      if (order.scheduledForUtc) addDetail("Scheduled for", orderDate(order.scheduledForUtc));
      if (order.subtotal != null) addDetail("Food subtotal", money(order.subtotal));
      if (order.deliveryFee != null) addDetail("Delivery fee", Number(order.deliveryFee) ? money(order.deliveryFee) : "FREE");
      if (Number(order.discount) > 0) addDetail("Discount", `- ${money(order.discount)}`);
      addDetail("Total", money(order.total));
      details.append(detailsToggle, detailsContent);
      const actions = document.createElement("div");
      actions.className = "saved-order-actions";
      const reorder = createButton("Reorder", "reorder-button");
      reorder.dataset.reorderOrderId = String(order.id);
      const call = document.createElement("a");
      call.href = `tel:${supportPhone}`;
      call.textContent = "Call help";
      const whatsapp = document.createElement("a");
      whatsapp.href = `https://wa.me/${supportPhone.replace("+", "")}?text=${encodeURIComponent(`Hi Keekos Restaurant, I need help with order #${order.id}.`)}`;
      whatsapp.target = "_blank";
      whatsapp.rel = "noopener";
      whatsapp.textContent = "WhatsApp help";
      actions.append(reorder, call, whatsapp);
      card.append(header, summary, tracking, details, actions, renderReview(order));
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
    if (!isServerPage) { showOrderHistoryError("Open the localhost website to view saved orders and tracking."); return; }
    try {
      const response = await fetch("/api/orders", { credentials: "same-origin", headers: { Accept: "application/json" } });
      if (response.status === 401) { window.location.replace(signInUrl()); return; }
      const payload = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(payload)) throw new Error(apiError(payload, "Unable to load your saved orders."));
      renderOrderHistory(payload);
    } catch (error) { showOrderHistoryError(error instanceof Error ? error.message : "Unable to load your saved orders."); }
  };
  const submitReview = async (orderId, rating, comment) => {
    if (!isServerPage || rating < 1 || rating > 5) throw new Error("Unable to save your feedback.");
      const token = await getCsrfToken();
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/review`, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify({ rating, comment: comment.slice(0, 300) })
      });
      if (response.status === 401) { window.location.replace(signInUrl()); return; }
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(apiError(payload, "Unable to save your rating."));
      await loadOrderHistory();
  };
  const renderSavedAddresses = (addresses) => {
    const container = document.querySelector("#saved-addresses");
    if (!container) return;
    container.replaceChildren();
    if (!addresses.length) {
      const empty = document.createElement("p");
      empty.textContent = "No saved addresses yet. Add one below for faster checkout.";
      container.append(empty);
      return;
    }
    addresses.forEach((address) => {
      const button = createButton("", "saved-address-button");
      button.dataset.savedAddress = JSON.stringify(address);
      button.dataset.addressId = String(address.id);
      button.setAttribute("aria-pressed", String(String(address.id) === String(selectedAddressId)));
      const label = document.createElement("strong");
      label.textContent = `${address.label}${address.isDefault ? " · Default" : ""}`;
      const copy = document.createElement("span");
      copy.textContent = `${address.address} - ${address.pincode}`;
      button.append(label, copy);
      if (address.recipientName && address.phone) {
        const contact = document.createElement("span");
        contact.textContent = `${address.recipientName} · ${address.phone}`;
        button.append(contact);
      }
      container.append(button);
    });
  };
  const loadSavedAddresses = async () => {
    if (!document.querySelector("#saved-addresses") || !isServerPage) return;
    const sequence = ++addressLoadSequence;
    try {
      const response = await fetch("/api/addresses", { credentials: "same-origin", headers: { Accept: "application/json" } });
      if (response.status === 401) { window.location.replace(signInUrl()); return; }
      const payload = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(payload)) throw new Error("Unable to load saved addresses.");
      if (sequence !== addressLoadSequence) return;
      savedAddresses = payload;
      const address = document.querySelector("#customer-address");
      const pincode = document.querySelector("#customer-pincode");
      const canSelectDefault = !initialAddressesLoaded && !addressSelectionTouched && !address?.value.trim() && !pincode?.value.trim() && getCheckedValue("fulfilment-type", "Delivery") === "Delivery";
      initialAddressesLoaded = true;
      if (canSelectDefault && payload.length) applySavedAddress(payload.find((item) => item.isDefault) || payload[0], true);
      renderSavedAddresses(savedAddresses);
    } catch {
      if (sequence !== addressLoadSequence) return;
      initialAddressesLoaded = true;
      const container = document.querySelector("#saved-addresses");
      if (savedAddresses.length) renderSavedAddresses(savedAddresses);
      else if (container) container.textContent = "Saved addresses could not be loaded. You can still enter an address below.";
    }
  };
  const loadFavourites = async () => {
    if (!document.querySelector(".food-card") || !isServerPage) return;
    try {
      const response = await fetch("/api/favourites", { credentials: "same-origin", headers: { Accept: "application/json" } });
      if (response.status === 401) return;
      const payload = await response.json().catch(() => null);
      if (response.ok && Array.isArray(payload?.productIds)) { favouriteProductIds = new Set(payload.productIds); renderMenuControls(); }
    } catch { /* Favourites are optional to the ordering flow. */ }
  };
  const toggleFavourite = async (productId) => {
    if (!isServerPage) return;
    try {
      const token = await getCsrfToken();
      const isFavourite = favouriteProductIds.has(productId);
      const response = await fetch(`/api/favourites/${encodeURIComponent(productId)}`, { method: isFavourite ? "DELETE" : "PUT", credentials: "same-origin", headers: { "X-CSRF-TOKEN": token, Accept: "application/json" } });
      if (response.status === 401) { window.location.replace(signInUrl()); return; }
      if (!response.ok) throw new Error("Unable to update favourite.");
      if (isFavourite) favouriteProductIds.delete(productId); else favouriteProductIds.add(productId);
      renderMenuControls();
    } catch { /* Do not interrupt the food-ordering flow if saving a favourite fails. */ }
  };
  const loadLoyalty = async () => {
    const container = document.querySelector("#loyalty-summary");
    if (!container || !isServerPage) return;
    try {
      const response = await fetch("/api/loyalty", { credentials: "same-origin", headers: { Accept: "application/json" } });
      if (response.status === 401) return;
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload) return;
      firstOrderEligible = Number(payload.orderCount) === 0;
      renderCheckoutTotals();
      container.replaceChildren();
      const score = document.createElement("strong");
      score.textContent = `${payload.points || 0} loyalty points`;
      const copy = document.createElement("span");
      copy.textContent = `${payload.pointsToNextReward || 50} points until your next reward. You earn 1 point for every Rs. 100.`;
      container.append(score, copy);
    } catch { /* Loyalty is supplementary to checkout. */ }
  };
  const applyMenuAvailability = (menu) => {
    if (!Array.isArray(menu)) return;
    const byId = new Map(menu.map((item) => [item.id, item]));
    document.querySelectorAll(".food-card[data-product-id]").forEach((card) => {
      const product = byId.get(card.dataset.productId);
      if (!product) return;
      card.querySelector(".dish-availability")?.remove();
      const label = document.createElement("span");
      label.className = `dish-availability${product.isAvailable ? "" : " is-sold-out"}`;
      label.textContent = product.isAvailable ? `${product.preparationMinutes || 25} min prep` : "Sold out today";
      card.querySelector(".card-label")?.after(label);
      card.classList.toggle("is-sold-out", !product.isAvailable);
      card.querySelectorAll(".add-item, .quantity-control").forEach((control) => { control.disabled = !product.isAvailable; });
    });
  };
  const loadRestaurantStatus = async () => {
    if (!isServerPage) return;
    try {
      const response = await fetch("/api/restaurant/status", { headers: { Accept: "application/json" } });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload) return;
      restaurantStatus = payload;
      document.querySelectorAll("[data-restaurant-status]").forEach((element) => { element.textContent = payload.message; element.classList.toggle("is-closed", !payload.isOpen); });
      document.querySelectorAll("[data-restaurant-hours]").forEach((element) => { element.textContent = payload.hours; });
      const slot = document.querySelector("#delivery-slot");
      if (slot && !slot.options.length) (payload.deliverySlots || []).forEach((value) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = value;
        slot.append(option);
      });
      applyMenuAvailability(payload.menu);
      renderCheckoutTotals();
    } catch { /* Static checkout remains useful when status cannot load. */ }
  };
  const syncFulfilmentFields = () => {
    const delivery = getCheckedValue("fulfilment-type", "Delivery") === "Delivery";
    document.querySelectorAll("[data-delivery-only]").forEach((element) => { element.hidden = !delivery; });
    document.querySelectorAll("[data-pickup-only]").forEach((element) => { element.hidden = delivery; });
    const address = document.querySelector("#customer-address");
    const pincode = document.querySelector("#customer-pincode");
    if (address) address.required = delivery;
    if (pincode) pincode.required = delivery;
    const editor = document.querySelector("#address-editor");
    const contactFields = document.querySelector("#address-contact-fields");
    const contactHint = document.querySelector("#address-contact-hint");
    if (contactFields) contactFields.hidden = delivery && Boolean(editor?.hidden) && (selectedAddressId === null || (selectedAddressHasContact && !contactFieldsEdited));
    if (contactHint) contactHint.hidden = !delivery || selectedAddressId === null || selectedAddressHasContact || !editor?.hidden;
    const addButton = document.querySelector("#address-add");
    if (addButton) addButton.setAttribute("aria-expanded", String(delivery && !editor?.hidden));
    renderCheckoutTotals();
  };
  const syncScheduleFields = () => {
    const scheduled = getCheckedValue("schedule-mode", "Now") === "Scheduled";
    document.querySelectorAll("[data-scheduled-only]").forEach((element) => { element.hidden = !scheduled; });
    const scheduledFor = document.querySelector("#scheduled-for");
    if (scheduledFor) scheduledFor.required = scheduled;
  };
  const syncPaymentFields = () => {
    const upi = getCheckedValue("payment-method", "Cash on delivery") === "UPI";
    document.querySelectorAll("[data-upi-only]").forEach((element) => { element.hidden = !upi; });
  };
  const enableCheckoutOptions = () => {
    const form = document.querySelector("#order-form");
    if (!form) return;
    form.addEventListener("click", (event) => {
      const button = event.target.closest("[data-apply-coupon]");
      if (!button) return;
      const input = form.querySelector("#coupon-code");
      if (input) { input.value = button.dataset.applyCoupon; renderCheckoutTotals(); }
    });
    form.addEventListener("change", (event) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.matches("input[name='fulfilment-type'], input[name='delivery-type']")) { addressSelectionTouched = true; addressInteractionVersion++; }
      if (event.target.matches("input[name='fulfilment-type']")) syncFulfilmentFields();
      if (event.target.matches("input[name='schedule-mode']")) syncScheduleFields();
      if (event.target.matches("input[name='payment-method']")) syncPaymentFields();
      if (event.target.matches("#coupon-code")) renderCheckoutTotals();
    });
    form.addEventListener("input", (event) => { if (event.target instanceof Element && event.target.matches("#coupon-code")) renderCheckoutTotals(); });
    form.addEventListener("input", (event) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.matches("#customer-address, #customer-pincode, #address-label")) { addressSelectionTouched = true; addressInteractionVersion++; }
      if (event.target.matches("#customer-name, #customer-phone")) { contactFieldsEdited = true; addressInteractionVersion++; }
    });
    form.querySelector("#address-add")?.addEventListener("click", startNewAddress);
    form.querySelector("#save-address-now")?.addEventListener("click", saveAddressNow);
    syncFulfilmentFields();
    syncScheduleFields();
    syncPaymentFields();
  };
  const enableOrderSubmission = () => {
    const form = document.querySelector("#order-form");
    const message = document.querySelector("#form-message");
    if (!form || !message) return;
    const addressPanel = document.querySelector("#checkout-address");
    const timingPanel = document.querySelector("#checkout-timing");
    const stepError = document.querySelector("#checkout-step-error");
    let checkoutStep = "address";
    form.noValidate = true;

    const setCheckoutStep = (step, focus = true) => {
      checkoutStep = step;
      document.body.dataset.checkoutStep = step;
      document.querySelectorAll("[data-checkout-view]").forEach((element) => {
        element.hidden = element.dataset.checkoutView !== step;
      });
      document.querySelectorAll("[data-checkout-address], [data-checkout-payment]").forEach((link) => {
        const current = step === (link.hasAttribute("data-checkout-address") ? "address" : "payment");
        if (current) link.setAttribute("aria-current", "step"); else link.removeAttribute("aria-current");
      });
      if (stepError) stepError.textContent = "";
      if (step === "payment") {
        const delivery = getCheckedValue("fulfilment-type", "Delivery") === "Delivery";
        const heading = document.querySelector("#payment-address-heading");
        const copy = document.querySelector("#payment-address-copy");
        const contact = document.querySelector("#payment-contact-copy");
        if (heading) heading.textContent = delivery ? "Delivery address" : "Pickup from Keekos";
        if (copy) copy.textContent = delivery ? `${form.querySelector("#customer-address").value.trim()} - ${form.querySelector("#customer-pincode").value.trim()}` : "Near Narayana Schools, Pendurthi, Visakhapatnam - 531173";
        if (contact) contact.textContent = `${form.querySelector("#customer-name").value.trim()} · ${form.querySelector("#customer-phone").value.trim()}`;
      }
      if (focus) {
        const panel = step === "address" ? addressPanel : timingPanel;
        panel?.focus({ preventScroll: true });
        panel?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };

    const validateAddress = () => {
      const name = form.querySelector("#customer-name");
      const phone = form.querySelector("#customer-phone");
      const address = form.querySelector("#customer-address");
      const pincode = form.querySelector("#customer-pincode");
      const delivery = getCheckedValue("fulfilment-type", "Delivery") === "Delivery";
      if (!name || !phone || !address || !pincode) return false;
      if (delivery && selectedAddressId === null && document.querySelector("#address-editor")?.hidden) {
        if (checkoutStep !== "address") setCheckoutStep("address", false);
        if (stepError) stepError.textContent = "Select a saved address or tap + Add new address.";
        document.querySelector("#address-add")?.focus();
        return false;
      }
      name.setCustomValidity(name.value.trim() ? "" : "Enter your name.");
      phone.setCustomValidity(/^[0-9]{10}$/.test(phone.value.trim()) ? "" : "Enter a valid 10-digit phone number.");
      const addressLength = address.value.trim().length;
      address.setCustomValidity(!delivery || (addressLength >= 8 && addressLength <= 500) ? "" : "Enter an address between 8 and 500 characters.");
      const pin = pincode.value.trim();
      pincode.setCustomValidity(!delivery || /^(530|531|532|533|534)[0-9]{3}$/.test(pin) ? "" : "Enter a serviceable 6-digit pincode starting with 530 to 534, or choose pickup.");
      const invalid = [name, phone, ...(delivery ? [address, pincode] : [])].find((input) => !input.validity.valid);
      if (!invalid) return true;
      if (checkoutStep !== "address") setCheckoutStep("address", false);
      if (invalid === address || invalid === pincode) {
        const editor = document.querySelector("#address-editor");
        if (editor) editor.hidden = false;
        selectedAddressId = null;
        selectedAddressHasContact = false;
        syncFulfilmentFields();
        renderSavedAddresses(savedAddresses);
      }
      if (invalid === name || invalid === phone) {
        const contactFields = document.querySelector("#address-contact-fields");
        if (contactFields) contactFields.hidden = false;
      }
      invalid.setAttribute("aria-invalid", "true");
      if (stepError) stepError.textContent = invalid.validationMessage || "Please check the highlighted delivery detail.";
      invalid.focus();
      invalid.reportValidity();
      return false;
    };
    const goToPayment = () => {
      if (stepError) stepError.textContent = "";
      if (!validateAddress()) return false;
      if (!cartItems().length) {
        if (stepError) stepError.textContent = "Add at least one dish to your order before continuing.";
        return false;
      }
      setCheckoutStep("payment");
      return true;
    };
    form.querySelector("#checkout-next")?.addEventListener("click", goToPayment);
    form.querySelector("#checkout-back")?.addEventListener("click", () => setCheckoutStep("address"));
    document.querySelector("[data-checkout-address]")?.addEventListener("click", (event) => { event.preventDefault(); setCheckoutStep("address"); });
    document.querySelector("[data-checkout-payment]")?.addEventListener("click", (event) => { event.preventDefault(); if (checkoutStep !== "payment") goToPayment(); else timingPanel?.scrollIntoView({ behavior: "smooth", block: "start" }); });
    document.querySelectorAll('a[href="#checkout-offers"]').forEach((link) => link.addEventListener("click", (event) => {
      event.preventDefault();
      if (checkoutStep === "payment" || goToPayment()) {
        const offers = document.querySelector("#checkout-offers");
        if (offers) { offers.open = true; offers.scrollIntoView({ behavior: "smooth", block: "start" }); }
      }
    }));
    document.querySelectorAll('a[href="#track-order"]').forEach((link) => link.addEventListener("click", () => {
      const history = document.querySelector("#track-order");
      if (history) history.hidden = false;
    }));
    form.addEventListener("input", (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        event.target.setCustomValidity("");
        event.target.removeAttribute("aria-invalid");
        if (stepError) stepError.textContent = "";
      }
    });
    const confirmation = document.querySelector("#order-confirmation");
    const trackingButton = confirmation?.querySelector(".track-confirmed-order");
    const trackingContent = confirmation?.querySelector("#confirmed-order-tracking");
    const detailsButton = confirmation?.querySelector(".view-confirmed-order");
    let confirmedOrder = null;
    trackingButton?.addEventListener("click", async () => {
      if (!confirmedOrder || !trackingContent) return;
      const opening = trackingContent.hidden;
      trackingContent.hidden = !opening;
      trackingButton.setAttribute("aria-expanded", String(opening));
      trackingButton.textContent = opening ? "Hide tracking" : "Track Order";
      if (!opening) return;
      trackingContent.replaceChildren(renderTracker(confirmedOrder));
      const orderId = confirmedOrder.id;
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/tracking`, { credentials: "same-origin", headers: { Accept: "application/json" } });
        if (!response.ok) return;
        const tracking = await response.json();
        if (confirmedOrder?.id !== orderId) return;
        confirmedOrder = { ...confirmedOrder, tracking };
        if (!trackingContent.hidden) trackingContent.replaceChildren(renderTracker(confirmedOrder));
      } catch { /* Keep the status returned when the order was placed. */ }
    });
    detailsButton?.addEventListener("click", async () => {
      if (!confirmedOrder) return;
      detailsButton.disabled = true;
      try {
        await loadOrderHistory();
        const history = document.querySelector("#track-order");
        if (history) history.hidden = false;
        const card = [...document.querySelectorAll("#order-history .saved-order")]
          .find((item) => item.dataset.orderId === String(confirmedOrder.id));
        const details = card?.querySelector(".saved-order-details");
        if (details) details.open = true;
        (details || document.querySelector("#track-order"))?.scrollIntoView({ behavior: "smooth", block: "start" });
      } finally {
        detailsButton.disabled = false;
      }
    });
    const setMessage = (text, isError = false) => {
      message.textContent = text;
      message.classList.toggle("is-error", isError);
      message.classList.toggle("is-success", !isError && Boolean(text));
    };
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      setMessage("");
      if (checkoutStep !== "payment") { goToPayment(); return; }
      if (!isServerPage) { setMessage("Open the localhost website to place an order and save it to MySQL.", true); return; }
      if (!cartItems().length) { setMessage("Add at least one item to your cart before placing an order.", true); return; }
      if (!validateAddress()) return;
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const button = document.querySelector('.place-order[form="order-form"]');
      if (!button) return;
      button.disabled = true;
      button.textContent = "Placing order...";
      try {
        const token = await getCsrfToken();
        const scheduleMode = getCheckedValue("schedule-mode", "Now");
        const scheduledValue = document.querySelector("#scheduled-for")?.value;
        const payload = {
          customerName: document.querySelector("#customer-name").value.trim(),
          phone: document.querySelector("#customer-phone").value.trim(),
          deliveryAddress: document.querySelector("#customer-address")?.value.trim() || "",
          pincode: document.querySelector("#customer-pincode")?.value.trim() || "",
          deliveryType: getCheckedValue("delivery-type", "Home"),
          specialInstructions: document.querySelector("#special-instructions")?.value.trim() || "",
          fulfilmentType: getCheckedValue("fulfilment-type", "Delivery"),
          paymentMethod: getCheckedValue("payment-method", "Cash on delivery"),
          scheduleMode,
          scheduledFor: scheduleMode === "Scheduled" && scheduledValue ? new Date(scheduledValue).toISOString() : null,
          deliverySlot: document.querySelector("#delivery-slot")?.value || "",
          couponCode: document.querySelector("#coupon-code")?.value.trim() || "",
          saveAddress: false,
          addressLabel: document.querySelector("#address-label")?.value.trim() || "",
          items: cartItems().map((item) => ({ productId: item.id, quantity: item.quantity, customization: item.customization }))
        };
        const response = await fetch("/api/orders", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json", "X-CSRF-TOKEN": token }, body: JSON.stringify(payload) });
        const result = await response.json().catch(() => null);
        if (response.status === 401) { window.location.replace(signInUrl()); return; }
        if (!response.ok) throw new Error(apiError(result, "Unable to place your order. Please try again."));
        const selectedAddress = savedAddresses.find((item) => String(item.id) === String(selectedAddressId));
        firstOrderEligible = false;
        cart = {};
        saveCart();
        render();
        form.reset();
        contactFieldsEdited = false;
        syncFulfilmentFields();
        syncScheduleFields();
        syncPaymentFields();
        if (selectedAddress) applySavedAddress(selectedAddress, true);
        else {
          selectedAddressId = null;
          selectedAddressHasContact = false;
          const editor = document.querySelector("#address-editor");
          if (editor) editor.hidden = true;
          syncFulfilmentFields();
          renderSavedAddresses(savedAddresses);
        }
        confirmedOrder = result;
        if (confirmation && trackingButton && trackingContent) {
          confirmation.querySelector(".order-confirmation-title").textContent = "Order Placed Successfully!";
          confirmation.querySelector(".order-confirmation-id").textContent = `Order #${result.id}`;
          confirmation.querySelector(".order-confirmation-copy").textContent = result.estimatedArrivalUtc ? `Estimated ${result.fulfilmentType === "Pickup" ? "pickup" : "arrival"}: ${etaDate(result.estimatedArrivalUtc)}.` : "Your order has been received.";
          trackingContent.replaceChildren();
          trackingContent.hidden = true;
          trackingButton.textContent = "Track Order";
          trackingButton.setAttribute("aria-expanded", "false");
          confirmation.hidden = false;
          confirmation.scrollIntoView({ behavior: "smooth", block: "center" });
        } else {
          setMessage(`Order #${result.id} is confirmed.`);
        }
        await Promise.all([loadOrderHistory(), loadSavedAddresses(), loadLoyalty()]);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Unable to place your order. Please try again.", true);
      } finally {
        button.disabled = false;
        renderCheckoutTotals();
      }
    });
  };
  const applySavedAddress = (address, automatic = false) => {
    if (!automatic) { addressSelectionTouched = true; addressInteractionVersion++; contactFieldsEdited = false; }
    selectedAddressId = address.id;
    selectedAddressHasContact = Boolean(address.recipientName?.trim() && /^[0-9]{10}$/.test(address.phone || ""));
    const fulfilment = document.querySelector("input[name='fulfilment-type'][value='Delivery']");
    if (fulfilment) fulfilment.checked = true;
    const addressInput = document.querySelector("#customer-address");
    const pincodeInput = document.querySelector("#customer-pincode");
    const labelInput = document.querySelector("#address-label");
    const nameInput = document.querySelector("#customer-name");
    const phoneInput = document.querySelector("#customer-phone");
    if (addressInput) addressInput.value = address.address || "";
    if (pincodeInput) pincodeInput.value = address.pincode || "";
    if (labelInput) labelInput.value = address.label || "";
    if (nameInput && (!automatic || !nameInput.value.trim())) nameInput.value = address.recipientName || "";
    if (phoneInput && (!automatic || !phoneInput.value.trim())) phoneInput.value = address.phone || "";
    const deliveryType = document.querySelector(`input[name='delivery-type'][value='${address.deliveryType || "Home"}']`);
    if (deliveryType) deliveryType.checked = true;
    [addressInput, pincodeInput, labelInput, nameInput, phoneInput].forEach((input) => { if (input) { input.setCustomValidity(""); input.removeAttribute("aria-invalid"); } });
    const editor = document.querySelector("#address-editor");
    if (editor) editor.hidden = true;
    syncFulfilmentFields();
    const status = document.querySelector("#address-save-status");
    if (status) status.textContent = "";
    renderSavedAddresses(savedAddresses);
  };
  const startNewAddress = () => {
    addressSelectionTouched = true;
    addressInteractionVersion++;
    const editor = document.querySelector("#address-editor");
    const address = document.querySelector("#customer-address");
    const pincode = document.querySelector("#customer-pincode");
    const label = document.querySelector("#address-label");
    if (editor?.hidden || selectedAddressId !== null) {
      [address, pincode, label].forEach((input) => { if (input) { input.value = ""; input.setCustomValidity(""); input.removeAttribute("aria-invalid"); } });
      const home = document.querySelector("input[name='delivery-type'][value='Home']");
      if (home) home.checked = true;
    }
    selectedAddressId = null;
    selectedAddressHasContact = false;
    if (editor) editor.hidden = false;
    syncFulfilmentFields();
    const status = document.querySelector("#address-save-status");
    if (status) status.textContent = "";
    renderSavedAddresses(savedAddresses);
    address?.focus();
  };
  const saveAddressNow = async () => {
    const address = document.querySelector("#customer-address");
    const pincode = document.querySelector("#customer-pincode");
    const label = document.querySelector("#address-label");
    const name = document.querySelector("#customer-name");
    const phone = document.querySelector("#customer-phone");
    const button = document.querySelector("#save-address-now");
    const status = document.querySelector("#address-save-status");
    if (!address || !pincode || !label || !name || !phone || !button || !status) return;
    addressSelectionTouched = true;
    name.setCustomValidity(name.value.trim() ? "" : "Enter the recipient's name.");
    phone.setCustomValidity(/^[0-9]{10}$/.test(phone.value.trim()) ? "" : "Enter a valid 10-digit phone number.");
    address.setCustomValidity(address.value.trim().length >= 8 && address.value.trim().length <= 500 ? "" : "Enter an address between 8 and 500 characters.");
    pincode.setCustomValidity(/^(530|531|532|533|534)[0-9]{3}$/.test(pincode.value.trim()) ? "" : "Enter a serviceable 6-digit pincode starting with 530 to 534.");
    label.setCustomValidity("");
    const invalid = [name, phone, address, pincode].find((input) => !input.validity.valid);
    if (invalid) { status.textContent = invalid.validationMessage; invalid.focus(); invalid.reportValidity(); return; }
    if (!label.value.trim()) { status.textContent = "Enter a name for this address before saving."; label.focus(); return; }
    const addressToSave = { label: label.value.trim(), address: address.value.trim(), pincode: pincode.value.trim(), deliveryType: getCheckedValue("delivery-type", "Home"), recipientName: name.value.trim(), phone: phone.value.trim() };
    const versionAtSave = ++addressInteractionVersion;
    button.disabled = true;
    status.textContent = "Saving address...";
    ++addressLoadSequence;
    initialAddressesLoaded = true;
    try {
      const token = await getCsrfToken();
      const response = await fetch("/api/addresses", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify(addressToSave)
      });
      if (response.status === 401) { window.location.replace(signInUrl()); return; }
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.id) throw new Error(apiError(payload, "Unable to save this address."));
      savedAddresses = [...savedAddresses, payload];
      if (addressInteractionVersion === versionAtSave) { contactFieldsEdited = false; applySavedAddress(payload, true); }
      else { renderSavedAddresses(savedAddresses); status.textContent = "Address saved."; }
      await loadSavedAddresses();
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Unable to save this address.";
      await loadSavedAddresses();
    } finally { button.disabled = false; }
  };
  const reorder = (orderId) => {
    const order = latestOrders.get(String(orderId));
    if (!order) return;
    const customizations = new Map((order.customizations || []).map((item) => [item.productId, item]));
    (order.items || []).forEach((item) => {
      if (!catalog[item.productId]) return;
      const saved = customizations.get(item.productId);
      cart[item.productId] = { quantity: Math.min(99, cartQuantity(item.productId) + Number(item.quantity || 0)), customization: normalizeCustomization(saved) };
    });
    saveCart();
    render();
    const message = document.querySelector("#form-message");
    if (message) {
      message.textContent = `Order #${order.id} has been added to your food bag. Review it above before placing again.`;
      message.className = "form-message is-success";
      document.querySelector("#order-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const doneButton = event.target.closest(".dish-customization-done");
    if (doneButton) {
      const panel = doneButton.closest("details");
      if (panel) {
        panel.open = false;
        panel.querySelector("summary")?.focus();
      }
      return;
    }
    const favouriteButton = event.target.closest("button[data-favourite-product-id]");
    if (favouriteButton) { toggleFavourite(favouriteButton.dataset.favouriteProductId); return; }
    const savedAddressButton = event.target.closest("button[data-saved-address]");
    if (savedAddressButton) {
      try { applySavedAddress(JSON.parse(savedAddressButton.dataset.savedAddress)); } catch { /* Ignore malformed saved address data. */ }
      return;
    }
    const reorderButton = event.target.closest("button[data-reorder-order-id]");
    if (reorderButton) { reorder(reorderButton.dataset.reorderOrderId); return; }
    const addButton = event.target.closest("button.add-item[data-product-id]");
    if (addButton && !addButton.disabled) { addProduct(addButton.dataset.productId); return; }
    const quantityButton = event.target.closest("[data-quantity-change]");
    if (!quantityButton || quantityButton.disabled) return;
    const productId = quantityButton.dataset.productId;
    const change = Number(quantityButton.dataset.quantityChange);
    if (productId && Number.isFinite(change)) setQuantity(productId, cartQuantity(productId) + change);
  });
  document.addEventListener("change", (event) => {
    if (!(event.target instanceof Element)) return;
    const quantityInput = event.target.closest("[data-quantity-input]");
    if (quantityInput) { setQuantity(quantityInput.dataset.productId, Number(quantityInput.value)); return; }
    const customizationInput = event.target.closest("[data-customization-field]");
    if (!customizationInput) return;
    const field = customizationInput.dataset.customizationField;
    const value = customizationInput instanceof HTMLInputElement && customizationInput.type === "checkbox" ? customizationInput.checked : customizationInput.value;
    updateCustomization(customizationInput.dataset.productId, field, value);
  });

  initialiseMenuCards();
  enableSearch();
  enableCheckoutOptions();
  enableOrderSubmission();
  render();
  loadRestaurantStatus();
  loadOrderHistory();
  loadSavedAddresses();
  loadFavourites();
  loadLoyalty();
  if (document.querySelector("#order-history") && isServerPage) {
    window.setInterval(() => {
      const history = document.querySelector("#order-history");
      if (!history?.contains(document.activeElement)) loadOrderHistory();
    }, 30000);
  }
})();
