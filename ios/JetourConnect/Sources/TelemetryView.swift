import SwiftUI
import Charts

private struct Reading: Identifiable { let hour: Int; let value: Double; var id: Int { hour } }

struct TelemetryView: View {
    @State private var selected = "АКБ"
    private let metrics = ["АКБ", "Салон", "Двигатель"]
    private let series: [String: (String, Color, [Double])] = [
        "АКБ": ("В", JetourTheme.cyan, [12.6,12.6,12.5,12.5,12.5,12.4,12.4,12.3,12.4,12.6,12.7,12.7,12.6,12.6,12.5,12.5,12.6,12.7,12.8,12.8,12.7,12.7,12.6,12.6]),
        "Салон": ("°C", JetourTheme.green, [19,19,19,18,18,18,19,20,21,22,23,23,23,22,22,22,21,21,21,20,20,20,19,19]),
        "Двигатель": ("°C", JetourTheme.amber, [43,42,42,41,41,42,43,47,55,62,68,71,73,74,73,70,66,61,57,53,50,48,46,44])
    ]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    ScreenTitle(title: "Телеметрия", subtitle: "Почасовые значения за 24 часа")
                    Picker("Показатель", selection: $selected) {
                        ForEach(metrics, id: \.self) { Text($0).tag($0) }
                    }.pickerStyle(.segmented)
                    let data = series[selected] ?? series["АКБ"]!
                    AppCard {
                        VStack(alignment: .leading, spacing: 12) {
                            HStack { Text(selected).font(.headline); Spacer(); Text("\(data.2.last ?? 0, specifier: "%.1f") \(data.0)").font(.title2.bold()).foregroundStyle(data.1) }
                            Chart(Array(data.2.enumerated()), id: \.offset) { point in
                                let index = point.offset
                                let value = point.element
                                AreaMark(x: .value("Час", index), y: .value("Значение", value))
                                    .foregroundStyle(LinearGradient(colors: [data.1.opacity(0.3), data.1.opacity(0.02)], startPoint: .top, endPoint: .bottom))
                                LineMark(x: .value("Час", index), y: .value("Значение", value))
                                    .foregroundStyle(data.1).lineStyle(StrokeStyle(lineWidth: 2.5, lineCap: .round))
                                PointMark(x: .value("Час", index), y: .value("Значение", value))
                                    .foregroundStyle(data.1).symbolSize(index.isMultiple(of: 4) ? 18 : 0)
                            }
                            .chartXAxis { AxisMarks(values: [0,4,8,12,16,20,23]) { value in AxisValueLabel { if let h=value.as(Int.self){ Text(String(format:"%02d:00",h)).font(.caption2) } } } }
                            .frame(height: 190)
                            Text("Демонстрационные показания. После API график будет строиться по данным автомобиля.")
                                .font(.caption).foregroundStyle(JetourTheme.muted)
                        }
                    }
                    AppCard {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Фиксации по часам").font(.headline)
                            ForEach(Array(data.2.enumerated()), id: \.offset) { hour, value in
                                SettingReading(hour: hour, value: value, unit: data.0)
                            }
                        }
                    }
                }.padding(.horizontal, 16).padding(.bottom, 26)
            }
            .background(JetourTheme.background.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
        }
    }
}

private struct SettingReading: View {
    let hour: Int; let value: Double; let unit: String
    var body: some View { HStack { Text(String(format: "%02d:00", hour)).foregroundStyle(JetourTheme.muted); Spacer(); Text("\(value, specifier: "%.1f") \(unit)").monospacedDigit() }.font(.subheadline) }
}

