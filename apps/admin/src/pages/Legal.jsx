import React from 'react';

const UPDATED = '13 December 2026';
const WEB = import.meta.env.VITE_API_URL || 'https://api.vymera.app';

const Block = ({ title, children }) => (
  <div className="bg-white rounded-lg shadow p-6">
    <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
      <h2 className="text-xl font-semibold text-gray-900">{title}</h2>
      <a
        className="text-sm text-primary-600 hover:underline"
        href={`${WEB}/${title === 'Privacy Policy' ? 'privacy' : title === 'Terms of Service' ? 'terms' : 'refund'}`}
        target="_blank"
        rel="noreferrer"
      >
        Open public page
      </a>
    </div>
    <div className="space-y-4 text-gray-700 text-sm leading-relaxed">{children}</div>
  </div>
);

const Legal = () => {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">Legal Information</h1>
        <p className="mt-2 text-gray-600">
          Canonical policies for Vymera (app, web and Play Console). Last updated {UPDATED}.
        </p>
      </div>

      <Block title="Privacy Policy">
        <p>
          Vymera is operated by Alphabetin Consulting &amp; IT Services Pvt. Ltd. This summary matches
          the public policy at <a className="text-primary-600" href={`${WEB}/privacy`}>{WEB}/privacy</a>.
        </p>
        <h3 className="font-semibold text-gray-900">Account and messages</h3>
        <p>
          We collect the mobile number used to sign in, profile fields, and device/push records for
          delivery. Text messages are encrypted on the phone before send; the server relays the
          encrypted copy until delivery, then deletes the message body. Chat history stays on the
          phone. Encrypted chat backups go to the user&apos;s Google Drive folder.
        </p>
        <h3 className="font-semibold text-gray-900">Calls and notifications</h3>
        <p>
          Voice and video calls connect through our call service and are not end-to-end encrypted.
          A short call log may appear in the 1:1 chat. Push tokens and a quiet on-device alert poll
          deliver message/call alerts when the app is closed or locked. There is no permanent idle
          &quot;running&quot; notification.
        </p>
        <h3 className="font-semibold text-gray-900">Vault and Digital Card</h3>
        <p>
          Document Vault encrypts files on the phone (M-PIN / biometrics). Documents live as encrypted
          files in the app’s private storage; notes stay in on-device app storage. Optional Vault cloud
          sync stores ciphertext and key material so documents can be restored on a new phone — the
          server cannot read file contents. Digital Card details stay on-device until shared.
        </p>
        <h3 className="font-semibold text-gray-900">Channels and groups</h3>
        <p>
          Channels are public broadcast feeds in Updates. Followers see posts, channel info and
          follower count, not each other. Admins may upload a logo, share invite links
          (api.vymera.app/c/…), and post text, photos, videos, files, audio, location, contacts or
          polls. A verified mark may appear after 1,00,000 followers or by Vymera admin action. The
          official Vymera channel is always verified and every account follows it for product
          updates. Groups are private chats with invite links (api.vymera.app/g/…) and optional
          group calls. Channel posts and group invite metadata are stored on our servers as needed
          to deliver the feature.
        </p>
        <h3 className="font-semibold text-gray-900">Contacts, media, location</h3>
        <p>
          Contact numbers (not names) may be sent only to check who already uses Vymera. Camera,
          microphone, files and location are used only when the user chooses those features. We do
          not sell personal data for advertising.
        </p>
        <h3 className="font-semibold text-gray-900">Retention and contact</h3>
        <p>
          Account deletion removes profile and sent message content (limited security records may
          remain where required). Children under 13 may not use Vymera. Privacy: privacy@vymera.app.
          Support: support@vymera.app. Legal / grievance: legal@vymera.app.
        </p>
      </Block>

      <Block title="Terms of Service">
        <p>
          These terms are between the user and Alphabetin Consulting &amp; IT Services Pvt. Ltd. Full
          text: <a className="text-primary-600" href={`${WEB}/terms`}>{WEB}/terms</a>.
        </p>
        <h3 className="font-semibold text-gray-900">Eligibility and account</h3>
        <p>
          Users must be at least 13 (under 18 with guardian agreement). Sign-in uses a one-time code
          on a phone with that SIM. Accounts may be deleted in-app or at {WEB}/delete-account.
        </p>
        <h3 className="font-semibold text-gray-900">Acceptable use</h3>
        <p>
          No harassment, spam, scams, illegal content or service abuse. Users may report or block.
          We may remove content or suspend accounts that break the terms or as required by law.
        </p>
        <h3 className="font-semibold text-gray-900">Channels and groups</h3>
        <p>
          Channel admins may publish public updates and share invite links. Followers do not see
          each other. Group admins may share join links and use group calls. Illegal, spam or
          impersonating content may be removed. The official Vymera channel is managed by the
          Vymera team and is followed by all accounts for product notices.
        </p>
        <h3 className="font-semibold text-gray-900">Service</h3>
        <p>
          The service is provided as available. Calls depend on network quality. Incoming-call alerts
          are short-lived. Governed by the laws of India.
        </p>
      </Block>

      <Block title="Refund Policy">
        <p>
          Creating an account, chatting, and standard calls do not require an in-app purchase today.
          If a paid plan is offered later, unused plans may be refunded within 7 days; store purchases
          also follow Google Play / App Store rules. Ask via Profile → Support or support@vymera.app.
          Full text: <a className="text-primary-600" href={`${WEB}/refund`}>{WEB}/refund</a>.
        </p>
      </Block>

      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-xl font-semibold text-gray-900 mb-4">Company</h2>
        <div className="space-y-2 text-gray-700 text-sm">
          <p><strong>Alphabetin Consulting &amp; IT Services Pvt. Ltd.</strong></p>
          <p>Website: <a className="text-primary-600" href="https://alphabet-in.com">https://alphabet-in.com</a></p>
          <p>Admin panel: <a className="text-primary-600" href={`${WEB}/admin/`}>{WEB}/admin/</a></p>
          <p>Web client: <a className="text-primary-600" href={`${WEB}/web/`}>{WEB}/web/</a></p>
          <p className="text-gray-500 mt-2">Policy date: {UPDATED}</p>
        </div>
      </div>
    </div>
  );
};

export default Legal;
