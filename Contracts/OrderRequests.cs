namespace HomeFood.Contracts;

public sealed record CreateOrderRequest(
  string? CustomerName,
  string? Phone,
  string? DeliveryAddress,
  string? Pincode,
  string? DeliveryType,
  string? SpecialInstructions,
  string? FulfilmentType,
  string? PaymentMethod,
  string? ScheduleMode,
  DateTimeOffset? ScheduledFor,
  string? DeliverySlot,
  string? CouponCode,
  bool SaveAddress,
  string? AddressLabel,
  IReadOnlyList<OrderLineRequest>? Items);

public sealed record OrderLineRequest(
  string? ProductId,
  int Quantity,
  DishCustomizationRequest? Customization);

public sealed record DishCustomizationRequest(
  string? SpiceLevel,
  bool NoOnionGarlic,
  string? AddOn,
  string? PortionSize,
  string? Note);

public sealed record OrderReviewRequest(int Rating, string? Comment);
