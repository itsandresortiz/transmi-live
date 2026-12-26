export interface TripUpdate {
  readonly tripId: string;
  readonly routeId?: string;
  /** Segundos de retraso (negativo = adelantado). */
  readonly delaySeconds: number | null;
  readonly nextStop?: { readonly stopId: string; readonly arrivalAt?: number; /** Número de orden, solo para el historial. */ readonly sequence?: number };
  readonly reportedAt?: number;
  /** Solo para el historial (`decodeTripUpdates(…, true)`): el bus que hace el viaje. */
  readonly vehicleId?: string;
  /** Ídem: hora programada de salida («04:55:00»). */
  readonly startTime?: string;
}
