import SwiftUI

struct WarmupsView: View {
    @AppStorage("warmupEnabled") private var enabled = false
    @AppStorage("warmupThreshold") private var threshold = -18
    @AppStorage("warmupDuration") private var duration = 15

    private let records: [WarmupRecord] = [
        .init(date: "Сегодня", start: "06:30", stop: "06:45", cabin: "−12 → 5 °C", engine: "−18 → 42 °C", minutes: 15),
        .init(date: "Вчера", start: "05:50", stop: "06:05", cabin: "−10 → 7 °C", engine: "−19 → 44 °C", minutes: 15),
        .init(date: "12 дек.", start: "06:10", stop: "06:25", cabin: "−8 → 8 °C", engine: "−17 → 43 °C", minutes: 15)
    ]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    ScreenTitle(title: "Прогревы", subtitle: "Автоматический запуск по температуре двигателя")
                    AppCard {
                        VStack(alignment: .leading, spacing: 15) {
                            Toggle(isOn: $enabled) { Label("Автопрогрев", systemImage: "thermometer.snowflake") }
                                .tint(JetourTheme.green).font(.headline)
                            Divider().overlay(JetourTheme.line)
                            Stepper(value: $threshold, in: -40...10) { SettingRow(title: "Порог запуска", value: "\(threshold) °C") }
                            Stepper(value: $duration, in: 5...60, step: 5) { SettingRow(title: "Время работы", value: "\(duration) мин") }
                            SettingRow(title: "Климат", value: "AUTO · 22 °C")
                            SettingRow(title: "Охрана", value: "Остаётся включённой")
                            Text("Настройки сохраняются на этом устройстве. В демо-режиме двигатель не запускается.")
                                .font(.caption).foregroundStyle(JetourTheme.amber)
                        }
                    }
                    AppCard {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Статистика · демо").font(.headline)
                            SettingRow(title: "Циклов прогрева", value: "3")
                            SettingRow(title: "Общее время", value: "45 мин")
                            SettingRow(title: "Средний прирост салона", value: "+12 °C")
                            SettingRow(title: "Средний прирост двигателя", value: "+31 °C")
                        }
                    }
                    AppCard {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Последние прогревы · демо").font(.headline)
                            ForEach(records) { record in
                                VStack(alignment: .leading, spacing: 5) {
                                    HStack { Text(record.date).font(.subheadline.weight(.semibold)); Spacer(); Text("\(record.minutes) мин").foregroundStyle(JetourTheme.green) }
                                    Text("\(record.start)–\(record.stop) · салон \(record.cabin) · двигатель \(record.engine)")
                                        .font(.caption).foregroundStyle(JetourTheme.muted)
                                }
                                if record.id != records.last?.id { Divider().overlay(JetourTheme.line) }
                            }
                        }
                    }
                    DemoLabel()
                }.padding(.horizontal, 16).padding(.bottom, 26)
            }
            .background(JetourTheme.background.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
        }
    }
}

private struct SettingRow: View {
    let title: String; let value: String
    var body: some View { HStack { Text(title).foregroundStyle(JetourTheme.muted); Spacer(); Text(value).fontWeight(.semibold) } }
}

private struct WarmupRecord: Identifiable {
    let id = UUID(); let date: String; let start: String; let stop: String; let cabin: String; let engine: String; let minutes: Int
}

