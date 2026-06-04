import sys
import pandas as pd
import matplotlib.pyplot as plt
import matplotlib.dates as mdates

def main():
    if len(sys.argv) < 2:
        print("Usage: python plot.py <file1.csv> [<file2.csv> ...]")
        sys.exit(1)

    file_paths = sys.argv[1:]
    
    datasets = []
    min_duration = float('inf')

    for file_path in file_paths:
        try:
            df = pd.read_csv(file_path)
        except Exception as e:
            print(f"Error reading file {file_path}: {e}")
            continue

        if df.empty:
            print(f"The provided CSV file {file_path} is empty.")
            continue

        start_time = df['timestamp'].iloc[0]
        # Convert to relative time in seconds
        df['relative_time'] = (df['timestamp'] - start_time) / 1000.0
        
        duration = df['relative_time'].iloc[-1]
        if duration < min_duration:
            min_duration = duration

        datasets.append((file_path, df))

    if not datasets:
        print("No valid data to plot.")
        sys.exit(1)

    # Create figure
    plt.figure(figsize=(12, 6))

    for file_path, df in datasets:
        # Trim to the minimum duration across all datasets
        df = df[df['relative_time'] <= min_duration].copy()

        # Plotting Loss Percentage vs Time
        plt.plot(df['relative_time'], df['lossPercentage'], marker='o', linestyle='-', label=file_path, markersize=4)

    # Formatting
    plt.title('BLE Accelerometer Packet Loss Over Time')
    plt.xlabel('Time (seconds)')
    plt.ylabel('Packet Loss (%)')
    
    plt.grid(True, linestyle='--', alpha=0.7)
    plt.xlim(left=0, right=min_duration)
    plt.ylim(bottom=0, top=5) # ensure y-axis starts at 0% minimum
    plt.legend()
    plt.tight_layout()

    # Show the plot window
    print("Close the plot window to exit.")
    plt.show()

if __name__ == "__main__":
    main()
