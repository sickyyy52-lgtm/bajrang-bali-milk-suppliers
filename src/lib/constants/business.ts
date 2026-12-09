export const BUSINESS_INFO = {
  name: 'Bajrang Bali Milk Suppliers',
  shortName: 'Bajrang Bali Dairy',
  city: 'Pune',
  state: 'Maharashtra',
  country: 'India',
  fullLocation: 'Pune, Maharashtra, India',
  whatsappDisplay: '+91 95953 87878',
  whatsappDigits: '919595387878',
  fulfillmentModes: [
    {
      id: 'home-delivery',
      title: 'Home Delivery',
      summary: 'Scheduled doorstep dairy delivery across served Pune neighbourhoods.',
    },
    {
      id: 'shop-pickup',
      title: 'Shop Pickup',
      summary: 'Direct counter collection from our Pune supply point at your convenience.',
    },
  ],
  orderingChannels: [
    {
      id: 'online-cart',
      title: 'Direct Online Checkout',
      summary: 'Select variants, review live stock, and place orders directly via our online cart.',
    },
    {
      id: 'order-tracking',
      title: 'Live Order Tracking',
      summary: 'Receive an instant order number and track fulfillment from preparation to delivery.',
    },
  ],
} as const;
