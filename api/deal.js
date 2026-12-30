import { detectGrowItems, growEligibility } from './_grow.js';
import { prototypeShippingPending, PROTO_SHIPPING_PRICE } from './_prototype.js';
import { optionsAreStale, optionsTrail } from './_options.js';
import { yesRecordLine } from './_yes-record.js';

async function reportError(system, endpoint, error, dealId, dealName) {
  try {
    await fetch('https://showoffinc.app.n8n.cloud/webhook/error-alert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system, endpoint,
        error: error.message || String(error),
        dealId: dealName ? `${dealName} (${dealId})` : (dealId || 'unknown'),
        timestamp: new Date().toISOString()
      })
    });
  } catch (e) { /* silent */ }
}

// Vercel serverless function to fetch deal + line items from HubSpot
export default async function handler(req, res) {
  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  // A HEAD request is a link checker or monitor, never a person (Scott
  // 2026-09-29: 20 HEAD checks every 5 min logged a fake "customer opened the
  // sketch" on an old UAB order). Answer it without reading anything, and say
  // who asked so the source can be found.
  if (req.method === 'HEAD') {
    console.log('[deal HEAD]', JSON.stringify({ dealId: req.query.dealId || req.query.dealNumber || '', ua: String(req.headers['user-agent'] || '').slice(0, 200), ref: req.headers.referer || '', ip: req.headers['x-forwarded-for'] || '' }));
    return res.status(200).end();
  }
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const { dealId } = req.query;

  if (!dealId) {
    return res.status(400).json({ error: 'dealId is required' });
  }

  const HUBSPOT_TOKEN = process.env.HUBSPOT_TOKEN;

  if (!HUBSPOT_TOKEN) {
    console.error('HUBSPOT_TOKEN not configured');
    return res.status(500).json({ error: 'HubSpot token not configured' });
  }

  const headers = {
    'Authorization': `Bearer ${HUBSPOT_TOKEN}`,
    'Content-Type': 'application/json'
  };

  let dealName = null;
  try {
    // First try to get deal directly by ID
    let deal = null;
    let hubspotDealId = dealId;

    const directResponse = await fetch(
      `https://api.hubapi.com/crm/v3/objects/deals/${dealId}?properties=dealname,amount,designer_notes,sketch_video_url,has_stoning,stoning_budget_low,stoning_budget_high,sketch_options,is_po_customer,sketch_approved,sketch_yes_record,ofcostumes,is_alteration,shipping_street_address__deal_,shipping_street_address_2__deal_,shipping_city,shipping_state,shipping_zip_code,shipping_address_confirmed_date,sketch,sketch_public_url,approved_sketch_link,added_grow_pleat____30_,added_grow_room___10_,hairpieces,has_bra_cups,sport__deal_,costume_components,company_name,prototype_method,lock_sketch_approve`,
      { headers }
    );

    if (directResponse.ok) {
      deal = await directResponse.json();
    } else {
      // If direct lookup fails, search by deal name containing the number
      console.log(`Direct lookup failed for ${dealId}, searching by name...`);

      const searchResponse = await fetch(
        'https://api.hubapi.com/crm/v3/objects/deals/search',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            filterGroups: [{
              filters: [{
                propertyName: 'dealname',
                operator: 'CONTAINS_TOKEN',
                value: dealId
              }]
            }],
            properties: ['dealname', 'amount', 'designer_notes', 'sketch_video_url', 'has_stoning', 'stoning_budget_low', 'stoning_budget_high', 'sketch_options', 'is_po_customer', 'sketch_approved', 'sketch_yes_record', 'ofcostumes', 'is_alteration', 'shipping_street_address__deal_', 'shipping_street_address_2__deal_', 'shipping_city', 'shipping_state', 'shipping_zip_code', 'shipping_address_confirmed_date', 'sketch', 'sketch_public_url', 'approved_sketch_link', 'added_grow_pleat____30_', 'added_grow_room___10_', 'hairpieces', 'has_bra_cups', 'sport__deal_', 'costume_components', 'company_name', 'prototype_method', 'lock_sketch_approve'],
            limit: 1
          })
        }
      );

      if (searchResponse.ok) {
        const searchData = await searchResponse.json();
        if (searchData.results && searchData.results.length > 0) {
          deal = searchData.results[0];
          hubspotDealId = deal.id;
        }
      }
    }

    if (!deal) {
      return res.status(404).json({ error: 'Deal not found', dealId });
    }
    dealName = deal.properties.dealname;

    // Check for payer contact on the deal
    let hasPayer = false;
    try {
      const contactAssocResponse = await fetch(
        `https://api.hubapi.com/crm/v4/objects/deals/${hubspotDealId}/associations/contacts`,
        { headers }
      );
      if (contactAssocResponse.ok) {
        const contactAssocData = await contactAssocResponse.json();
        hasPayer = (contactAssocData.results || []).some(r =>
          (r.associationTypes || []).some(a => a.typeId === 102 && a.label === 'Payer')
        );
      }
    } catch (e) { /* non-critical, default to false */ }

    // Get associated line items
    const assocResponse = await fetch(
      `https://api.hubapi.com/crm/v4/objects/deals/${hubspotDealId}/associations/line_items`,
      { headers }
    );

    let lineItems = [];

    if (assocResponse.ok) {
      const assocData = await assocResponse.json();
      const lineItemIds = (assocData.results || []).map(r => r.toObjectId);

      if (lineItemIds.length > 0) {
        // Fetch line item details
        const lineItemsResponse = await fetch(
          'https://api.hubapi.com/crm/v3/objects/line_items/batch/read',
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: lineItemIds.map(id => ({ id })),
              properties: ['name', 'price', 'quantity', 'amount', 'description', 'hs_product_id']
            })
          }
        );

        if (lineItemsResponse.ok) {
          const lineItemsData = await lineItemsResponse.json();
          lineItems = (lineItemsData.results || []).map(item => ({
            id: item.id,
            name: item.properties.name || 'Item',
            price: parseFloat(item.properties.price) || 0,
            quantity: parseInt(item.properties.quantity) || 1,
            amount: parseFloat(item.properties.amount) || 0,
            description: item.properties.description || '',
            productId: item.properties.hs_product_id || ''
          }));
        }
      }
    }

    // Resolve sketch URL: signed URL from file ID (priority) > approved_sketch_link > sketch_public_url
    let sketchUrl = null;
    const sketchFileId = deal.properties.sketch;
    if (sketchFileId) {
      try {
        const signedRes = await fetch(
          `https://api.hubapi.com/files/v3/files/${sketchFileId}/signed-url`,
          { headers }
        );
        if (signedRes.ok) {
          const signedData = await signedRes.json();
          sketchUrl = signedData.url;
        }
      } catch (e) { /* fall through to other sources */ }
    }
    if (!sketchUrl && deal.properties.approved_sketch_link) {
      sketchUrl = deal.properties.approved_sketch_link;
    }
    if (!sketchUrl && deal.properties.sketch_public_url) {
      sketchUrl = deal.properties.sketch_public_url;
    }

    // Calculate total
    const total = lineItems.reduce((sum, item) => sum + (item.amount || item.price * item.quantity), 0);

    // Grow add-ons (Phase 3 rework): pre-ON state is driven by existing grow
    // LINE ITEMS (created by the measurement form), eligibility by Erica's rules,
    // and we lock the toggle if an invoice already exists (grow changes wouldn't
    // reach an existing invoice). See Measurement_Addons_Grow_Rework_Spec.md.
    const grow = detectGrowItems(lineItems);
    const growElig = growEligibility(
      deal.properties.sport__deal_,
      deal.properties.costume_components,
      deal.properties.company_name
    );

    // Does the deal already have ANY invoice? (lock grow changes if so)
    let hasInvoice = false;
    try {
      const invRes = await fetch(
        `https://api.hubapi.com/crm/v4/objects/deals/${hubspotDealId}/associations/invoices`,
        { headers }
      );
      if (invRes.ok) {
        const invData = await invRes.json();
        hasInvoice = (invData.results || []).length > 0;
      }
    } catch (e) { /* non-critical; default false (do not lock on lookup error) */ }

    // "Customer opened it" for Erica's cockpit (2026-09-28). Logged on the main
    // app, NOT on the HubSpot deal (a deal write per view reset the stale-order
    // clock). Staff links carry &staff=1 and are not counted; never blocks the page.
    if (String(req.query.staff || '') !== '1') {
      try {
        await fetch('https://intake-form-theta.vercel.app/api/sketch-view', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dealId: deal.id }), signal: AbortSignal.timeout(3000) });
      } catch (e) { /* never block the customer's page */ }
    }

    // Option cards, unless the customer asked for a change after they were set
    // (then they are leftovers: hide them and erase them). Any trouble reading
    // the history leaves the cards exactly as they are.
    let sketchOptions = null;
    let sketchOptionsTrail = null;
    try {
      const parsed = JSON.parse(deal.properties.sketch_options || 'null');
      if (Array.isArray(parsed) && parsed.length > 0) sketchOptions = parsed;
    } catch (e) { sketchOptions = null; }
    if (sketchOptions) {
      try {
        const histRes = await fetch(
          `https://api.hubapi.com/crm/v3/objects/deals/${hubspotDealId}?propertiesWithHistory=sketch_options,sketch_approved`,
          { headers }
        );
        if (histRes.ok) {
          const hist = (await histRes.json()).propertiesWithHistory || {};
          sketchOptionsTrail = optionsTrail(hist.sketch_options, hist.sketch_approved);
          if (optionsAreStale(hist.sketch_options, hist.sketch_approved)) {
            const wipe = await fetch(`https://api.hubapi.com/crm/v3/objects/deals/${hubspotDealId}`, {
              method: 'PATCH', headers,
              body: JSON.stringify({ properties: { sketch_options: '', selected_sketch_option: '' } })
            });
            if (wipe.ok) {
              console.log(`[deal] leftover sketch options erased on ${hubspotDealId}: a change request or approval came after they were set`);
              // Leave a trace on the order with the cards themselves, so nothing vanishes silently.
              try {
                const esc = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                const were = sketchOptions.map((o) => {
                  const items = Array.isArray(o.items) ? o.items : [];
                  const total = items.reduce((sum, it) => sum + (parseFloat(it.price) || 0) * (parseInt(it.quantity, 10) || 1), 0);
                  return `${esc(o.label)}: ${esc(items.map((it) => `${it.name}${(parseInt(it.quantity, 10) || 1) > 1 ? ` x${parseInt(it.quantity, 10)}` : ''}`).join(', '))} ($${total.toFixed(2)})`;
                }).join(' &middot; ');
                await fetch('https://api.hubapi.com/crm/v3/objects/notes', {
                  method: 'POST', headers,
                  body: JSON.stringify({
                    properties: {
                      hs_timestamp: new Date().toISOString(),
                      hs_note_body: `<strong>🃏 Leftover sketch options taken off the customer's page (automatic)</strong><br>A change request or an approval was recorded after these options were set, so the customer's page no longer offers them.<br>Options that were showing: ${were}<br>Nothing was emailed. To offer options again, set them on the Set Sketch Options page.`
                    },
                    associations: [{ to: { id: hubspotDealId }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 214 }] }]
                  })
                });
              } catch (e) { /* the erase stands; the note is a courtesy */ }
              sketchOptions = null;
            }
          }
        }
      } catch (e) { /* keep the cards as they are */ }
    }

    // A yes Erica or Scott recorded FOR the customer: the approved page says
    // who, when and how (api/_yes-record.js). One extra read, only when the
    // order carries such a record; a failed read leaves the plain notice.
    let approvedFor = '';
    if (/^(approved|yes)$/i.test(String(deal.properties.sketch_approved || '').trim()) && deal.properties.sketch_yes_record) {
      try {
        const hr = await fetch(`https://api.hubapi.com/crm/v3/objects/deals/${hubspotDealId}?propertiesWithHistory=sketch_approved`, { headers });
        if (hr.ok) approvedFor = yesRecordLine(deal.properties.sketch_yes_record, ((await hr.json()).propertiesWithHistory || {}).sketch_approved);
      } catch (e) { approvedFor = ''; }
    }

    return res.status(200).json({
      approvedFor,
      dealId: deal.id,
      dealName: deal.properties.dealname || 'Your Order',
      amount: parseFloat(deal.properties.amount) || total,
      lineItems: lineItems,
      total: total,
      designerNotes: deal.properties.designer_notes || null,
      sketchVideoUrl: deal.properties.sketch_video_url || null,
      hasPayer: hasPayer,
      hasStoning: deal.properties.has_stoning === 'Yes',
      stoningBudgetLow: parseFloat(deal.properties.stoning_budget_low) || null,
      stoningBudgetHigh: parseFloat(deal.properties.stoning_budget_high) || null,
      isPoCustomer: deal.properties.is_po_customer === 'true',
      // Internal lock: hide the customer Approve button on the review page
      // (already-paid deals whose sketch was reopened/resubmitted). Request
      // Design Change stays available. Set only per-deal by Erica/Scott.
      lockSketchApprove: deal.properties.lock_sketch_approve === 'true',
      isAlteration: deal.properties.is_alteration === 'true',
      sketchApproved: deal.properties.sketch_approved || null,
      ofcostumes: parseInt(deal.properties.ofcostumes) || 1,
      // Grow: pre-ON from existing line items; eligibility from Erica's rules; lock if invoiced
      hasGrowPleatItem: grow.hasGrowPleatItem,
      hasGrowRoomItem: grow.hasGrowRoomItem,
      growPleatAmount: grow.growPleatAmount,
      growRoomAmount: grow.growRoomAmount,
      growPleatEligible: growElig.growPleatEligible,
      growRoomEligible: growElig.growRoomEligible,
      hasInvoice: hasInvoice,
      // Legacy deal-prop flags (kept as fallback; pre-ON is line-item driven now)
      addonGrowPleat: deal.properties.added_grow_pleat____30_ === 'true',
      addonGrowRoom: deal.properties.added_grow_room___10_ === 'true',
      // Prototype: $99 "Prototype 2-Way Shipping" auto-adds at approval (n8n).
      // Pending = method is 'shipping' and the item isn't on the deal yet —
      // the page shows it as a read-only row so the reviewed total matches the invoice.
      prototypeShippingPending: prototypeShippingPending(deal.properties.prototype_method, lineItems),
      prototypeShippingPrice: PROTO_SHIPPING_PRICE,
      // Hairpiece/Bra Cups: pre-fill from intake pick; sketch page charges these (unchanged)
      addonHairpiece: deal.properties.hairpieces === 'Hairpiece',
      addonBraCups: deal.properties.has_bra_cups === 'true',
      shippingAddress: {
        street: deal.properties.shipping_street_address__deal_ || '',
        street2: deal.properties.shipping_street_address_2__deal_ || '',
        city: deal.properties.shipping_city || '',
        state: deal.properties.shipping_state || '',
        zip: deal.properties.shipping_zip_code || ''
      },
      shippingConfirmed: !!deal.properties.shipping_address_confirmed_date,
      sketchUrl: sketchUrl,
      sketchOptions,
      // When the cards were set and how many sketches went out since (null when unknown).
      optionsTrail: sketchOptions ? sketchOptionsTrail : null
    });

  } catch (error) {
    console.error('Error fetching deal:', error.message);
    await reportError('sketch-review', '/api/deal', error, dealId, dealName);
    return res.status(500).json({ error: 'Failed to fetch deal data', details: error.message });
  }
}
