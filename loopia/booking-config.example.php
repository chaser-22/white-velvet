<?php
// Copy this file, name the copy booking-config.php, fill in the password and
// upload the copy to the domain folder, one level ABOVE public_html.
// Never commit the filled-in copy.

return [
    'smtp_host' => 'mailcluster.loopia.se',
    'smtp_port' => 587,

    // A mailbox at Loopia. The username is the full address.
    'smtp_user' => 'info@white-velvet.com',
    'smtp_pass' => '',

    // Sender of both emails. Keep it the same mailbox.
    'from_email' => 'info@white-velvet.com',
    'from_name' => 'White Velvet',

    // Where new bookings arrive.
    'to_email' => 'info@white-velvet.com',
];
