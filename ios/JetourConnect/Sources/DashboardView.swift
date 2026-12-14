import SwiftUI

struct DashboardView: View {
    @State private var alertMessage: String?

    var body: some View {
        NavigationStack {
            ScrollView(showsIndicators: false) {
                VStack(spacing: 14) {
                    HStack { ScreenTitle(title: "Jetour X70 Plus", subtitle: "StarLine S96 v2"); Spacer(); DemoLabel() }
                    AppCard {
                        VStack(alignment: .leading, spacing: 12) {
                            HStack {
                                Label("Охрана включена", systemImage: "lock.fill").foregroundStyle(JetourTheme.green)
                                Spacer()
                                Text("ОФЛАЙН").font(.caption2.weight(.bold)).foregroundStyle(JetourTheme.amber)
                            }.font(.subheadline.weight(.semibold))

                            Image("CarCover")
                                .resizable().scaledToFit().frame(height: 190)
                                .accessibilityLabel("Чёрный Jetour X70 Plus, вид сзади и сбоку")

                            Text("Данные демонстрационные · последнее обновление 08:43")
                                .font(.caption).foregroundStyle(JetourTheme.muted)

                            HStack(spacing: 8) {
                                ControlButton(title: "Охрана", symbol: "lock.fill", tint: JetourTheme.green) { alertMessage = "Статус охраны показан для примера" }
                                ControlButton(title: "Снять", symbol: "lock.open", tint: .white) { alertMessage = "Команда появится после подключения API" }
                                ControlButton(title: "Запуск", symbol: "engine.combustion.fill", tint: .white) { alertMessage = "Команда появится после подключения API" }
                                ControlButton(title: "Сигнал", symbol: "horn.fill", tint: .white) { alertMessage = "Команда появится после подключения API" }
                            }
                        }
                    }

                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                        MetricCard(title: "Топливо", value: "39 л", detail: "из 57 л · 68%", symbol: "fuelpump.fill", tint: JetourTheme.green)
                        MetricCard(title: "Салон", value: "21 °C", detail: "температура", symbol: "thermometer.medium", tint: JetourTheme.cyan)
                        MetricCard(title: "Двигатель", value: "47 °C", detail: "температура", symbol: "engine.combustion.fill", tint: JetourTheme.amber)
                        MetricCard(title: "АКБ", value: "12.4 В", detail: "напряжение", symbol: "battery.75percent", tint: JetourTheme.green)
                    }

                    AppCard {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Быстрый доступ").font(.headline)
                            NavigationLink { WarmupsView() } label: { QuickRow(symbol: "thermometer.snowflake", title: "Прогревы", subtitle: "Порог −18 °C · 15 минут") }
                            NavigationLink { ScenariosView() } label: { QuickRow(symbol: "snowflake", title: "Сценарии", subtitle: "Холод · Жара · Комфорт") }
                        }
                    }
                }
                .padding(.horizontal, 16).padding(.bottom, 28)
            }
            .background(JetourTheme.background.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            .alert("Демо-режим", isPresented: Binding(get: { alertMessage != nil }, set: { if !$0 { alertMessage = nil } })) {
                Button("Понятно", role: .cancel) { alertMessage = nil }
            } message: { Text(alertMessage ?? "") }
        }
    }
}

private struct ControlButton: View {
    let title: String
    let symbol: String
    let tint: Color
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Image(systemName: symbol).font(.system(size: 20, weight: .medium)).frame(height: 24)
                Text(title).font(.caption2.weight(.medium)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundStyle(tint)
            .frame(maxWidth: .infinity).padding(.vertical, 10)
            .background(JetourTheme.panel, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(tint.opacity(title == "Охрана" ? 0.6 : 0.18), lineWidth: 1))
        }
        .buttonStyle(.plain)
    }
}

private struct MetricCard: View {
    let title: String; let value: String; let detail: String; let symbol: String; let tint: Color
    var body: some View {
        AppCard {
            VStack(alignment: .leading, spacing: 5) {
                Label(title, systemImage: symbol).font(.caption).foregroundStyle(tint)
                Text(value).font(.system(size: 23, weight: .bold, design: .rounded))
                Text(detail).font(.caption2).foregroundStyle(JetourTheme.muted)
            }
        }
    }
}

private struct QuickRow: View {
    let symbol: String; let title: String; let subtitle: String
    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: symbol).foregroundStyle(JetourTheme.green).frame(width: 30)
            VStack(alignment: .leading, spacing: 2) { Text(title).font(.subheadline.weight(.semibold)); Text(subtitle).font(.caption).foregroundStyle(JetourTheme.muted) }
            Spacer(); Image(systemName: "chevron.right").font(.caption.weight(.bold)).foregroundStyle(JetourTheme.muted)
        }.contentShape(Rectangle())
    }
}

