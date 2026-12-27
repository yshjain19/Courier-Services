const store = require('../models/store');
const { bySlug, allowedSources } = require('../models/couriers');

const render = (res, view, data) => res.render(view, data);

function buildCourierSchemas(res, courier) {
  const origin = res.locals.siteUrl;
  const pageUrl = `${origin}${courier.path}`;
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Service',
      name: `${courier.name} Enquiry & Booking – Rajwada, Indore`,
      serviceType: `${courier.name} courier enquiry`,
      description: courier.description,
      url: pageUrl,
      provider: {
        '@type': 'LocalBusiness',
        name: res.locals.business,
        telephone: '+91 99771 53076',
        url: origin,
        address: {
          '@type': 'PostalAddress',
          streetAddress: '6, Prince Yashwant Rd, near Rajwada, Nihalpura, Kanungo Bakhal, Rajwada',
          addressLocality: 'Indore',
          addressRegion: 'Madhya Pradesh',
          postalCode: '452007',
          addressCountry: 'IN'
        }
      },
      areaServed: { '@type': 'City', name: 'Indore' }
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${origin}/` },
        { '@type': 'ListItem', position: 2, name: courier.name, item: pageUrl }
      ]
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: `Is this the official website of ${courier.name}?`,
          acceptedAnswer: {
            '@type': 'Answer',
            text: `No. ${res.locals.business} is an independent local multi-courier booking and enquiry counter in Rajwada, Indore. All courier names and trademarks belong to their respective owners.`
          }
        },
        {
          '@type': 'Question',
          name: `How can I check ${courier.name} rates and PIN serviceability?`,
          acceptedAnswer: {
            '@type': 'Answer',
            text: `Submit the 3-field quick enquiry form with your 6-digit destination PIN code, or call/WhatsApp ${res.locals.phoneDisplay}. Final availability, rates and delivery estimates are confirmed at the counter.`
          }
        }
      ]
    }
  ];
}

exports.home = (req, res) => render(res, 'home', {
  title: 'Multi-Courier Booking in Rajwada, Indore – Madhur, Xpressbees, Nandan, Sky King, GMS, Delhivery & Amazon',
  description: 'Independent multi-courier counter near Rajwada, Indore. Check PIN availability and rates for Madhur Courier, Xpressbees (Express Bee), Shree Nandan Courier (Nandan Express), Sky King, GMS, Delhivery and Amazon shipping.'
});

exports.courier = courier => (req, res) => render(res, 'courier', {
  title: courier.title,
  description: courier.description,
  courier,
  extraSchema: buildCourierSchemas(res, courier)
});

exports.madhur = exports.courier(bySlug.get('madhur-courier'));

exports.privacy = (req, res) => render(res, 'privacy', {
  title: 'Privacy Policy',
  description: 'How enquiry and customer consent data is used.'
});

exports.enquiry = async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const mobile = String(req.body.mobile || '').replace(/\D/g, '').slice(-10);
  const destinationPincode = String(req.body.destinationPincode || '').replace(/\D/g, '').slice(0, 6);
  if (name.length < 2 || mobile.length !== 10 || !/^[1-9][0-9]{5}$/.test(destinationPincode)) {
    return res.status(400).render('message', {
      title: 'Please check your details',
      description: '',
      message: 'Name, valid 10-digit mobile and valid 6-digit India destination PIN code are required.',
      back: req.get('referer') || '/'
    });
  }
  const source = allowedSources.has(req.body.source) ? req.body.source : 'home';
  /* Quick enquiry is contact-only and never becomes WhatsApp marketing consent. */
  await store.add('leads', {
    id: store.id('lead'),
    name,
    mobile,
    destinationPincode,
    consentToContact: false,
    whatsappOptIn: false,
    status: 'new',
    source,
    createdAt: new Date().toISOString()
  });
  render(res, 'thanks', {
    title: 'Enquiry received',
    description: 'Your courier enquiry has been saved.'
  });
};
