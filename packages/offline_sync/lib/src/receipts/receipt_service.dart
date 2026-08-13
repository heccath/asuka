/// Reçus provisoires → définitifs (offline-sync.md §10, cash-management.md §8).
///
/// - Hors-ligne : l'appareil émet un **reçu provisoire** `P-<device>-<seq>`
///   (imprimable, visible client) ;
/// - À la synchronisation : le serveur attribue le **n° définitif** (`R-…`)
///   renvoyé dans l'acquittement ;
/// - La numérotation continue par caisse/jour est strictement **serveur**.
library;

class ReceiptService {
  ReceiptService({String? deviceId}) : _deviceId = deviceId ?? 'device';

  final String _deviceId;
  int _seq = 0;

  /// Numéro provisoire local : `P-<device>-<seq>` (§10).
  String provisoire() {
    _seq++;
    return 'P-${_deviceId.replaceAll('-', '').toUpperCase()}-${_seq.toString().padLeft(3, '0')}';
  }

  /// Reçu affiché hors-ligne (mention légale — §10).
  String mentionProvisoire() =>
      'Reçu provisoire — sera remplacé par le reçu n° définitif à la synchronisation';

  /// Vrai si un numéro de reçu est un provisoire local.
  static bool estProvisoire(String receiptNo) =>
      receiptNo.startsWith('P-');

  /// Vrai si un numéro de reçu est définitif (attribué par le serveur).
  static bool estDefinitif(String receiptNo) =>
      receiptNo.startsWith('R-');
}
