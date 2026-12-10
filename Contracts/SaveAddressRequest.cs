namespace HomeFood.Contracts;

public sealed record SaveAddressRequest(string? Label, string? Address, string? Pincode, string? DeliveryType, string? RecipientName, string? Phone);
