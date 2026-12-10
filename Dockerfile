FROM mcr.microsoft.com/dotnet/sdk:9.0 AS build
WORKDIR /src

COPY ["HomeFood.csproj", "./"]
RUN dotnet restore "./HomeFood.csproj"

COPY . .
RUN dotnet publish "./HomeFood.csproj" --configuration Release --output /app/publish /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:9.0 AS final
WORKDIR /app
COPY --from=build /app/publish .

EXPOSE 10000
ENTRYPOINT ["sh", "-c", "dotnet HomeFood.dll --urls http://0.0.0.0:${PORT:-10000}"]
