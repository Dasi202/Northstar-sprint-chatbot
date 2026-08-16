// ========== app.js – UI logic + chatbot wiring (MVP) ==========
    // (orderLookup, returnEligibility, intent matchers are embedded)

    // ----- mock dataset (orderLookup) -----
    const orderDB = [
      { orderId: '1001', status: 'Delivered', deliveryDate: '2026-07-22', shipDate: '2026-07-18', items: ['Bluetooth speaker', 'charging cable'] },
      { orderId: '1002', status: 'Shipped', deliveryDate: null, shipDate: '2026-08-10', items: ['wool sweater', 'scarf'] },
      { orderId: '1003', status: 'Processing', deliveryDate: null, shipDate: null, items: ['wireless earbuds'] },
      { orderId: '1004', status: 'Delivered', deliveryDate: '2026-08-01', shipDate: '2026-07-29', items: ['yoga mat', 'resistance bands'] },
      { orderId: '1005', status: 'Shipped', deliveryDate: null, shipDate: '2026-08-12', items: ['leather wallet'] },
      { orderId: '1006', status: 'Delivered', deliveryDate: '2026-07-30', shipDate: '2026-07-27', items: ['smart watch'] },
    ];

    // final sale SKUs (non-returnable)
    const finalSaleSKUs = ['earrings-gold', 'underwear-pack', 'gift-card-50', 'custom-monogram-bag', 'beauty-serum-opened'];

    // ----- orderLookup.js -----
    function lookupOrder(orderId) {
      const id = orderId.trim().replace('#', '').toUpperCase();
      const order = orderDB.find(o => o.orderId === id);
      if (!order) return null;
      return { ...order };
    }

    // ----- returnEligibility.js (based on policy) -----
    function checkReturnEligibility(orderId, daysSinceDelivery = null, condition = 'unused', isFinalSale = false) {
      const order = lookupOrder(orderId);
      if (!order) return { eligible: false, reason: 'Order not found' };

      // final sale override
      const hasFinalSaleItem = order.items.some(item => finalSaleSKUs.some(sku => item.toLowerCase().includes(sku.toLowerCase())));
      if (hasFinalSaleItem || isFinalSale) {
        return { eligible: false, reason: 'Final sale item — not returnable (see policy Section 4)' };
      }

      // window check: 30 days from delivery (or ship date for pre-order/backorder, but we simplify)
      if (order.deliveryDate) {
        const delivery = new Date(order.deliveryDate);
        const now = new Date();
        const diffDays = Math.floor((now - delivery) / (1000 * 60 * 60 * 24));
        if (diffDays > 30) {
          return { eligible: false, reason: `Return window exceeded (${diffDays} days). Policy: 30 days from delivery.` };
        }
      } else if (order.shipDate) {
        // if not delivered yet, but shipped: use shipDate as reference (pre-order/backorder)
        const ship = new Date(order.shipDate);
        const now = new Date();
        const diffDays = Math.floor((now - ship) / (1000 * 60 * 60 * 24));
        if (diffDays > 30) {
          return { eligible: false, reason: `30-day window from ship date exceeded (${diffDays} days).` };
        }
      } else {
        // processing / not shipped
        return { eligible: false, reason: 'Order not yet shipped. Contact support if urgent.' };
      }

      // condition checks (sellable standard)
      if (condition === 'washed' || condition === 'stained' || condition === 'odor') {
        return { eligible: false, reason: 'Item does not meet "sellable" standard (washed/stains/odor). See Section 3 & 5.' };
      }
      if (condition === 'damaged packaging') {
        return { eligible: true, partial: true, refundPercent: 85, note: 'Damaged packaging — 85% partial refund.' };
      }
      if (condition === 'missing accessories') {
        return { eligible: true, partial: true, refundPercent: 75, note: 'Missing accessories — 75% partial refund.' };
      }
      if (condition === 'visible wear') {
        return { eligible: true, partial: true, refundPercent: 50, note: 'Visible wear — 50% partial refund.' };
      }

      // default: full refund eligible
      return { eligible: true, refundPercent: 100, note: 'Eligible for full refund to original payment method.' };
    }

    // ----- intents (matching) -----
    function matchOrderStatusIntent(input) {
      const lower = input.toLowerCase();
      // check for order id pattern
      const matchId = lower.match(/#?(\d{4,5})/);
      if (!matchId) return null;
      const orderId = matchId[1];
      const order = lookupOrder(orderId);
      if (!order) return { intent: 'orderStatus', reply: `Order #${orderId} not found. Please check the number.` };
      
      let statusReply = `Order #${orderId}: **${order.status}**. `;
      if (order.deliveryDate) statusReply += `Delivered on ${order.deliveryDate}. `;
      else if (order.shipDate) statusReply += `Shipped on ${order.shipDate}. `;
      else statusReply += `Processing — not yet shipped. `;
      statusReply += `Items: ${order.items.join(', ')}.`;
      return { intent: 'orderStatus', reply: statusReply };
    }

    function matchReturnRefundIntent(input) {
      const lower = input.toLowerCase();
      // check for order id
      const matchId = lower.match(/#?(\d{4,5})/);
      let orderId = matchId ? matchId[1] : null;

      // if no order id, try to extract from "order #1001" pattern
      if (!orderId) {
        const idFromText = lower.match(/order\s*#?(\d{4,5})/);
        if (idFromText) orderId = idFromText[1];
      }

      // if still no order id, return a general policy reply
      if (!orderId) {
        if (lower.includes('refund')) {
          return { intent: 'returnRefund', reply: 'Refunds are processed within 48h of return scan, then 3-5 business days to card. For store credit, instant upon scan. See policy Section 8.' };
        }
        if (lower.includes('return policy') || lower.includes('return') || lower.includes('eligible')) {
          return { intent: 'returnRefund', reply: 'Northstar 30-day return window from delivery. Items must be unused with original packaging. Final sale items (jewelry, undergarments, digital goods) are not returnable. See Sections 3 & 4.' };
        }
        return null;
      }

      // order exists? 
      const order = lookupOrder(orderId);
      if (!order) {
        return { intent: 'returnRefund', reply: `Order #${orderId} not found. Please check the number.` };
      }

      // detect condition/context from input
      let condition = 'unused';
      if (lower.includes('washed') || lower.includes('shrink')) condition = 'washed';
      else if (lower.includes('stain') || lower.includes('odor')) condition = 'stained';
      else if (lower.includes('packaging') || lower.includes('box')) condition = 'damaged packaging';
      else if (lower.includes('missing') || lower.includes('accessory')) condition = 'missing accessories';
      else if (lower.includes('wear') || lower.includes('scuff')) condition = 'visible wear';

      // check final sale via items (mock)
      const hasFinal = order.items.some(it => finalSaleSKUs.some(sku => it.toLowerCase().includes(sku.toLowerCase())));
      const eligibility = checkReturnEligibility(orderId, null, condition, hasFinal);

      let reply = `Order #${orderId}: `;
      if (!eligibility.eligible) {
        reply += eligibility.reason;
      } else if (eligibility.partial) {
        reply += `Return eligible (partial). ${eligibility.note}`;
      } else {
        reply += `Return eligible. ${eligibility.note}`;
      }
      // add return instructions
      if (eligibility.eligible) {
        reply += ` To initiate, contact support or use self-service portal.`;
      }
      return { intent: 'returnRefund', reply };
    }

    // ----- master chatbot router (chatbot.js) -----
    function processUserInput(input) {
      if (!input || input.trim().length === 0) return 'Please ask a question about your order or return.';

      const trimmed = input.trim();
      // try order status first
      const statusResult = matchOrderStatusIntent(trimmed);
      if (statusResult) return statusResult.reply;

      // try return/refund
      const returnResult = matchReturnRefundIntent(trimmed);
      if (returnResult) return returnResult.reply;

      // fallback: policy summary
      return `I can help with order status, returns, and refunds. Try "order #1001" or "return policy". For detailed policy, see Northstar 30-day window and final sale exceptions.`;
    }

    // ----- UI logic (app.js) -----
    const responseArea = document.getElementById('responseDisplay');
    const emptyState = document.getElementById('emptyState');
    const chatMessages = document.getElementById('chatMessages');
    const userInput = document.getElementById('userInput');
    const sendBtn = document.getElementById('sendBtn');

    function displayResponse(text) {
      // hide empty state, show messages container
      emptyState.style.display = 'none';
      chatMessages.style.display = 'block';

      // create message element
      const msgDiv = document.createElement('div');
      msgDiv.className = 'msg-item bot-message';
      msgDiv.innerHTML = `<i class="fas fa-robot"></i><span>${text.replace(/\n/g, '<br>')}</span>`;
      
      // append and keep scroll
      chatMessages.appendChild(msgDiv);
      responseArea.scrollTop = responseArea.scrollHeight;
    }

    function clearAndDisplay(text) {
      // clear previous messages (keep only the new one)
      chatMessages.innerHTML = '';
      chatMessages.style.display = 'block';
      emptyState.style.display = 'none';
      const msgDiv = document.createElement('div');
      msgDiv.className = 'msg-item bot-message';
      msgDiv.innerHTML = `<i class="fas fa-robot"></i><span>${text.replace(/\n/g, '<br>')}</span>`;
      chatMessages.appendChild(msgDiv);
      responseArea.scrollTop = 0;
    }

    function handleSubmit() {
      const raw = userInput.value.trim();
      if (!raw) return;
      const reply = processUserInput(raw);
      clearAndDisplay(reply);
      userInput.value = '';
    }

    // Quick action helper
    window.quickAsk = function(phrase) {
      userInput.value = phrase;
      handleSubmit();
    };

    // Event listeners
    sendBtn.addEventListener('click', handleSubmit);
    userInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleSubmit();
    });

    // initial example
    setTimeout(() => {
      clearAndDisplay('👋 Welcome! I’m Northstar’s self-service assistant. Ask about your order (e.g. "order #1001") or return/refund policy. Quick buttons above.');
    }, 200);